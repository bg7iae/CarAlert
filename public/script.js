document.addEventListener('DOMContentLoaded', async function() {
    const form = document.getElementById('notifyForm');
    const provinceBtns = document.querySelectorAll('.province-btn');
    const provinceDisplay = document.getElementById('provinceDisplay');
    const plateNumberInput = document.getElementById('plateNumber');
    const phoneInput = document.getElementById('contactPhone');
    const submitBtn = document.getElementById('submitBtn');
    const btnText = document.querySelector('.btn-text');
    const loading = document.querySelector('.loading');
    const messageDiv = document.getElementById('message');
    
    let selectedProvince = '粤'; // 默认省份
    
    // 从服务器获取默认省份
    try {
        const response = await fetch('/api/config');
        const config = await response.json();
        if (config.defaultProvince) {
            selectedProvince = config.defaultProvince;
            provinceDisplay.textContent = selectedProvince;
            // 设置默认选中
            provinceBtns.forEach(btn => {
                if (btn.dataset.province === selectedProvince) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            });
        }
    } catch (error) {
        console.error('获取配置失败:', error);
    }

    // 省份按钮点击事件
    provinceBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            provinceBtns.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            selectedProvince = this.dataset.province;
            provinceDisplay.textContent = selectedProvince;
        });
    });

    // 车牌号格式化（只允许字母和数字）
    plateNumberInput.addEventListener('input', function(e) {
        let value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        e.target.value = value;
    });

    // 手机号只允许数字
    if (phoneInput) {
        phoneInput.addEventListener('input', function(e) {
            let v = e.target.value.replace(/\D/g, '');
            e.target.value = v.slice(0, 11);
        });
    }

    // 表单提交
    form.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        const plateNumber = plateNumberInput.value.trim();
        const contactPhone = phoneInput ? phoneInput.value.trim() : '';
        
        if (!plateNumber) {
            showMessage('请输入车牌号', 'error');
            return;
        }

        if (plateNumber.length < 5) {
            showMessage('车牌号格式不正确', 'error');
            return;
        }
        
        // 组合完整车牌号
        const licensePlate = selectedProvince + plateNumber;

        // 如果填写了手机号，则校验为 11 位数字
        if (contactPhone) {
            if (!/^\d{11}$/.test(contactPhone)) {
                showMessage('手机号格式错误，请输入11位数字', 'error');
                return;
            }
        }

        // 显示加载状态
        setLoading(true);
        hideMessage();

        try {
            const response = await fetch('/api/notify', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ licensePlate, contactPhone: contactPhone || undefined })
            });

            const data = await response.json();

            if (data.success) {
                if (data.isValid) {
                    showMessage('✅ 通知已发送！车主将收到挪车通知消息。', 'success');
                } else {
                    showMessage('⚠️ 车牌号无效！请检查重新输入。', 'warning');
                }
                
                // 清空输入框
                plateNumberInput.value = '';
                if (phoneInput) phoneInput.value = '';
            } else {
                showMessage(data.error || '发送失败，请重试', 'error');
            }
        } catch (error) {
            console.error('请求失败:', error);
            showMessage('网络错误，请检查连接后重试', 'error');
        } finally {
            setLoading(false);
        }
    });

    function setLoading(isLoading) {
        submitBtn.disabled = isLoading;
        if (isLoading) {
            btnText.style.display = 'none';
            loading.style.display = 'block';
        } else {
            btnText.style.display = 'block';
            loading.style.display = 'none';
        }
    }

    function showMessage(text, type) {
        messageDiv.textContent = text;
        messageDiv.className = `message ${type}`;
        messageDiv.style.display = 'block';
        
        // 3秒后自动隐藏成功消息
        if (type === 'success') {
            setTimeout(hideMessage, 3000);
        }
    }

    function hideMessage() {
        messageDiv.style.display = 'none';
    }
});