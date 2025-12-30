const axios = require('axios');

class LocationService {
  static async getLocationByIP(ip) {
    try {
      const response = await axios.get(`http://ip-api.com/json/${ip}?lang=zh-CN`);
      if (response.data.status === 'success') {
        return {
          country: response.data.country,
          region: response.data.regionName,
          city: response.data.city,
          lat: response.data.lat,
          lon: response.data.lon,
          isp: response.data.isp
        };
      }
    } catch (error) {
      console.error('获取地理位置失败:', error.message);
    }
    return null;
  }

  static parseUserAgent(userAgent) {
    if (!userAgent) return null;
    
    const info = { browser: 'Unknown', os: 'Unknown', device: 'Unknown' };

    if (/Windows/i.test(userAgent)) info.os = 'Windows';
    else if (/Mac OS X/i.test(userAgent)) info.os = 'macOS';
    else if (/Linux/i.test(userAgent)) info.os = 'Linux';
    else if (/Android/i.test(userAgent)) info.os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(userAgent)) info.os = 'iOS';

    if (/Chrome/i.test(userAgent)) info.browser = 'Chrome';
    else if (/Firefox/i.test(userAgent)) info.browser = 'Firefox';
    else if (/Safari/i.test(userAgent)) info.browser = 'Safari';
    else if (/Edge/i.test(userAgent)) info.browser = 'Edge';

    if (/Mobile/i.test(userAgent)) info.device = 'Mobile';
    else if (/Tablet/i.test(userAgent)) info.device = 'Tablet';
    else info.device = 'Desktop';

    return info;
  }

  static getRealIP(req) {
    return req.headers['x-forwarded-for'] || 
           req.headers['x-real-ip'] || 
           req.connection.remoteAddress || 
           req.socket.remoteAddress ||
           req.ip;
  }
}

module.exports = LocationService;