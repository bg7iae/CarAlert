// 全局异常处理，防止未捕获异常导致进程崩溃
process.on('uncaughtException', (err) => {
  console.error('未捕获异常:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('未处理的Promise拒绝:', reason);
});

require('dotenv').config();
const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const cors = require('cors');
const axios = require('axios');
const LocationService = require('./utils/locationService');

const app = express();
// 请求日志，便于排查请求流向
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 数据库初始化
const dbPath = path.join(__dirname, 'data', 'notifications.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    license_plate TEXT NOT NULL,
    is_valid BOOLEAN NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME,
    status TEXT DEFAULT 'pending',
    ip_address TEXT,
    location_info TEXT,
    user_agent TEXT,
    device_info TEXT
  )`);
  
  // 添加新列（如果不存在）
  db.run(`ALTER TABLE notifications ADD COLUMN ip_address TEXT`, () => {});
  db.run(`ALTER TABLE notifications ADD COLUMN location_info TEXT`, () => {});
  db.run(`ALTER TABLE notifications ADD COLUMN user_agent TEXT`, () => {});
  db.run(`ALTER TABLE notifications ADD COLUMN device_info TEXT`, () => {});
});

// Telegram Bot初始化
const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { 
  polling: true,
  baseApiUrl: process.env.TELEGRAM_BASEURL || 'https://api.telegram.org'
});
const chatId = process.env.TELEGRAM_CHAT_ID;
const validPlates = process.env.VALID_LICENSE_PLATES.split(',').map(p => p.trim());
const notificationInterval = parseInt(process.env.NOTIFICATION_INTERVAL) * 1000;
const defaultProvince = process.env.DEFAULT_PROVINCE || '粤';

// 存储活跃的通知
const activeNotifications = new Map();

// 车牌格式验证
function isValidLicensePlateFormat(plate) {
  const pattern = /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-Z][A-Z0-9]{4,5}[A-Z0-9挂学警港澳]$/;
  return pattern.test(plate);
}

// 发送Telegram通知
async function sendTelegramNotification(licensePlate, isValid, locationInfo = null, deviceInfo = null, clientIP = null) {
  let message = isValid 
    ? `🚗 挪车通知

车牌号：${licensePlate}
请尽快挪车！`
    : `⚠️ 错误车牌通知

车牌号：${licensePlate}
格式错误或未授权的车牌`;
  
  // 添加位置信息
  if (locationInfo) {
    message += `

📍 提交位置：${locationInfo.city || '未知'}, ${locationInfo.region || ''}
🌐 ISP：${locationInfo.isp || '未知'} (${clientIP || '未知'})`;
  }
  
  // 添加设备信息
  if (deviceInfo) {
    message += `
📱 设备：${deviceInfo.device} | ${deviceInfo.os} | ${deviceInfo.browser}`;
  }
  
  message += '\n\n回复 /d 确认已处理';
  
  try {
    console.log('准备发送消息:', message);
    const result = await bot.sendMessage(chatId, message);
    console.log('消息发送成功:', result.message_id);
  } catch (error) {
    console.error('发送Telegram消息失败:', error.message);
  }
}

// 开始重复通知
function startRepeatedNotification(licensePlate, isValid, locationInfo = null, deviceInfo = null, clientIP = null) {
  const key = licensePlate;
  
  if (activeNotifications.has(key)) {
    return; // 已存在通知
  }
  
  const intervalId = setInterval(async () => {
    await sendTelegramNotification(licensePlate, isValid, locationInfo, deviceInfo, clientIP);
  }, notificationInterval);
  
  activeNotifications.set(key, intervalId);
}

// 停止重复通知
function stopRepeatedNotification(licensePlate) {
  const key = licensePlate;
  const intervalId = activeNotifications.get(key);
  
  if (intervalId) {
    clearInterval(intervalId);
    activeNotifications.delete(key);
    return true;
  }
  return false;
}

// API路由：提交车牌号
app.post('/api/notify', async (req, res) => {
  const { licensePlate } = req.body;
  
  if (!licensePlate) {
    return res.status(400).json({ error: '车牌号不能为空' });
  }
  
  const isValidFormat = isValidLicensePlateFormat(licensePlate);
  const isValidPlate = validPlates.includes(licensePlate);
  
  // 获取客户端信息
  const clientIP = LocationService.getRealIP(req);
  const userAgent = req.headers['user-agent'];
  const deviceInfo = LocationService.parseUserAgent(userAgent);
  
  // 获取地理位置信息
  let locationInfo = null;
  try {
    locationInfo = await LocationService.getLocationByIP(clientIP);
  } catch (error) {
    console.error('获取地理位置失败:', error);
  }
  
  // 记录到数据库
  db.run(
    'INSERT INTO notifications (license_plate, is_valid, ip_address, location_info, user_agent, device_info) VALUES (?, ?, ?, ?, ?, ?)',
    [licensePlate, isValidPlate, clientIP, JSON.stringify(locationInfo), userAgent, JSON.stringify(deviceInfo)],
    function(err) {
      if (err) {
        console.error('数据库插入失败:', err);
        return res.status(500).json({ error: '数据库插入失败' });
      }

      const insertedId = this.lastID;

      // 发送初始通知并根据是否为授权车牌决定是否重复通知
      (async () => {
        await sendTelegramNotification(licensePlate, isValidPlate, locationInfo, deviceInfo, clientIP);

        if (isValidPlate) {
          // 授权车牌：开始重复通知（直到 /d）
          startRepeatedNotification(licensePlate, isValidPlate, locationInfo, deviceInfo, clientIP);
        } else {
          // 非授权或格式不通过：只通知一次，标记为已完成，不需要 /d
          db.run(
            'UPDATE notifications SET responded_at = CURRENT_TIMESTAMP, status = ? WHERE id = ?',
            ['completed', insertedId],
            function(err) {
              if (err) {
                console.error('更新通知状态失败:', err);
              }
            }
          );
        }
      })();

      // 立即响应客户端（通知在后台发送）
      return res.json({
        success: true,
        message: '通知已发送',
        isValid: isValidPlate,
        formatValid: isValidFormat
      });
    }
  );
});

// Telegram Bot命令处理
bot.onText(/\/d$/, (msg) => {
  const chatId = msg.chat.id;
  
  // 获取最新的未响应通知
  db.get(
    'SELECT license_plate FROM notifications WHERE status = ? ORDER BY created_at DESC LIMIT 1',
    ['pending'],
    (err, row) => {
      if (err) {
        console.error('数据库查询失败:', err);
        return;
      }
      
      if (!row) {
        bot.sendMessage(chatId, '❓ 没有找到未处理的挪车请求');
        return;
      }
      
      const licensePlate = row.license_plate;
      
      // 停止重复通知
      const stopped = stopRepeatedNotification(licensePlate);
      
      if (stopped) {
        // 更新数据库状态
        db.run(
          'UPDATE notifications SET responded_at = CURRENT_TIMESTAMP, status = ? WHERE license_plate = ? AND status = ?',
          ['completed', licensePlate, 'pending'],
          function(err) {
            if (err) {
              console.error('数据库更新失败:', err);
            }
          }
        );
        
        bot.sendMessage(chatId, `✅ 已确认处理车牌 ${licensePlate} 的挪车请求`);
      } else {
        bot.sendMessage(chatId, `❌ 车牌 ${licensePlate} 的通知已停止或不存在`);
      }
    }
  );
});

// API路由：获取通知历史
app.get('/api/notifications', (req, res) => {
  db.all(
    'SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100',
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: '查询失败' });
      }
      res.json(rows);
    }
  );
});

// API路由：获取默认省份
app.get('/api/config', (req, res) => {
  res.json({ defaultProvince });
});

// 启动服务器
app.listen(PORT, '0.0.0.0', () => {
  console.log(`服务器运行在端口 ${PORT}`);
  console.log(`有效车牌数量: ${validPlates.length}`);
});

// 优雅关闭
process.on('SIGINT', () => {
  console.log('正在关闭服务器...');
  
  // 清理所有活跃通知
  activeNotifications.forEach((intervalId) => {
    clearInterval(intervalId);
  });
  
  db.close((err) => {
    if (err) {
      console.error('关闭数据库失败:', err);
    } else {
      console.log('数据库连接已关闭');
    }
  });
  
  process.exit(0);
});