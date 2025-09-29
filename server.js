const express = require('express');
const cors = require('cors');
const { chromium } = require('playwright');
const fs = require('fs');
const mysql = require('mysql2/promise');
const app = express();
const PORT = 3000;

// Middleware لتفعيل سياسة CORS وقبول البيانات بصيغة JSON
app.use(cors());
app.use(express.json());

// إعداد اتصال قاعدة البيانات
const dbConfig = {
    host: 'localhost', // أو عنوان IP للخادم
    user: 'root',      // اسم المستخدم
    password: '',      // كلمة المرور
    database: 'sham_v2' // اسم قاعدة البيانات الخاصة بك
};

// دالة لحفظ البيانات في قاعدة البيانات
async function saveToDatabase(data) {
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        console.log('✅ تم الاتصال بقاعدة البيانات.');

        const insertQuery = 'INSERT INTO transactions (id, amount, date) VALUES (?, ?, ?)';
        const checkQuery = 'SELECT id FROM transactions WHERE id = ?';
        
        for (const transaction of data) {
            // التحقق من وجود العملية في قاعدة البيانات أولاً
            const [rows] = await connection.execute(checkQuery, [transaction.id]);

            if (rows.length === 0) {
                // إذا لم يتم العثور على العملية، قم بإضافتها
                await connection.execute(insertQuery, [transaction.id, transaction.amount, transaction.date]);
                console.log(`✅ تم إضافة العملية: ${transaction.id}`);
            } else {
                // إذا كانت موجودة، قم بتخطيها
                console.log(`⚠️ العملية ${transaction.id} موجودة مسبقًا. تم التخطي.`);
            }
        }

        console.log('✅ انتهت عملية التحقق والحفظ.');
    } catch (error) {
        console.error('⚠️ حدث خطأ أثناء حفظ البيانات:', error.message);
    } finally {
        if (connection) {
            connection.end();
        }
    }
}

// دالة سحب البيانات
async function scrapeTransactions(cookies) {
    let browser;
    try {
        console.log('✅ تم استقبال الكوكيز. جاري تشغيل المتصفح...');
        browser = await chromium.launch({ headless: false });
        const context = await browser.newContext();
        await context.addCookies(cookies);
        const page = await context.newPage();

        console.log('🔄 جاري الانتقال إلى صفحة التحويلات...');
        await page.goto('https://shamcash.com/ar/application/transaction', { waitUntil: 'domcontentloaded' });
        
        // انتظار اختفاء مؤشر التحميل
        await page.waitForSelector('tbody tr td div[role="status"]', { state: 'hidden', timeout: 30000 });
        console.log('✅ انتهى التحميل داخل الجدول.');

        const transactions = await page.$$eval('tbody tr', (rows) => {
            return rows.map(row => {
                const cols = Array.from(row.querySelectorAll('td'));
                if (cols.length >= 4 && !cols[0].querySelector('div[role="status"]')) {
                    const txnId = cols[1].textContent.trim().replace('#', '');
                    const txnAmountText = cols[3].textContent.trim();
                    const txnDate = cols[2].textContent.trim();
                    const txnAmount = parseFloat(txnAmountText.replace(/[^0-9.]/g, ''));
                    
                    return {
                        id: txnId,
                        amount: txnAmount,
                        date: txnDate
                    };
                }
            }).filter(Boolean);
        });

        if (transactions.length > 0) {
            console.log('--- التحويلات التي تم العثور عليها ---');
            console.table(transactions);
            fs.writeFileSync('transactions.json', JSON.stringify(transactions, null, 2));
            console.log('✅ تم حفظ البيانات في ملف transactions.json');

            await saveToDatabase(transactions);

        } else {
            console.log('❌ لم يتم العثور على أي تحويلات في الصفحة. قد يكون الجدول فارغًا.');
        }

    } catch (error) {
        if (error.name === 'TimeoutError') {
            console.log('❌ انتهى وقت الانتظار لاختفاء مؤشر التحميل. قد لا يكون هناك تحويلات.');
        } else {
            console.error('⚠️ حدث خطأ غير متوقع:', error.message);
        }
    } finally {
        if (browser) {
            await browser.close();
            console.log('❌ تم إغلاق المتصفح.');
        }
    }
}

// نقطة الويب هوك التي ستستقبل الكوكيز
app.post('/webhook', (req, res) => {
    const cookies = req.body.cookies;
    if (!cookies) {
        return res.status(400).json({ success: false, message: 'Cookies not provided.' });
    }
    
    scrapeTransactions(cookies);

    res.json({ success: true, message: 'Scraping task initiated.' });
});

// تشغيل الخادم
app.listen(PORT, () => {
    console.log(`🚀 الخادم يعمل على http://localhost:${PORT}`);
    console.log(`💡 انتظر هنا لاستقبال الكوكيز...`);
});