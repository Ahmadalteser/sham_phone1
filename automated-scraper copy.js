const { chromium } = require('playwright');
const fs = require('fs').promises;
const mysql = require('mysql2/promise');
const path = require('path');

// إعدادات قاعدة البيانات
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'sham'
};

const cookiesFilePath = path.join(__dirname, 'cookies.json');

// دالة لحفظ البيانات في قاعدة البيانات
async function saveToDatabase(data) {
    let connection;
    try {
        connection = await mysql.createConnection(dbConfig);
        console.log('✅ تم الاتصال بقاعدة البيانات.');

        const insertQuery = 'INSERT INTO transactions (transaction_id, amount, date) VALUES (?, ?, ?)';
        const checkQuery = 'SELECT transaction_id FROM transactions WHERE transaction_id = ?';
        
        for (const transaction of data) {
            const [rows] = await connection.execute(checkQuery, [transaction.transaction_id]);

            if (rows.length === 0) {
                await connection.execute(insertQuery, [transaction.transaction_id, transaction.amount, transaction.date]);
                console.log(`✅ تم إضافة العملية: ${transaction.transaction_id}`);
            } else {
                console.log(`⚠️ العملية ${transaction.transaction_id} موجودة مسبقًا. تم التخطي.`);
            }
        }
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
        console.log('🔄 جاري سحب البيانات تلقائياً...');
        browser = await chromium.launch({ headless: true }); // headless: true للأتمتة
        const context = await browser.newContext();
        await context.addCookies(cookies);
        const page = await context.newPage();
        await page.goto('https://shamcash.com/ar/application/transaction', { waitUntil: 'domcontentloaded' });
        
        await page.waitForSelector('tbody tr td div[role="status"]', { state: 'hidden', timeout: 30000 });

        let lastHeight = 0;
        let newHeight = await page.evaluate('document.body.scrollHeight');
        while (lastHeight !== newHeight) {
            lastHeight = newHeight;
            await page.evaluate('window.scrollTo(0, document.body.scrollHeight)');
            await page.waitForTimeout(2000);
            newHeight = await page.evaluate('document.body.scrollHeight');
            console.log(`... تم التمرير، جاري تحميل المزيد من البيانات. ارتفاع الصفحة: ${newHeight}`);
        }
        console.log('✅ تم الوصول إلى نهاية الصفحة. جاري استخراج البيانات.');

        const transactions = await page.$$eval('tbody tr', (rows) => {
            return rows.map(row => {
                const cols = Array.from(row.querySelectorAll('td'));
                if (cols.length >= 4 && !cols[0].querySelector('div[role="status"]')) {
                    const txnId = cols[1].textContent.trim().replace('#', '');
                    const txnAmountText = cols[3].textContent.trim();
                    const txnDate = cols[2].textContent.trim();
                    const txnAmount = parseFloat(txnAmountText.replace(/[^0-9.]/g, ''));
                    
                    return {
                        transaction_id: txnId,
                        amount: txnAmount,
                        date: txnDate
                    };
                }
            }).filter(Boolean);
        });

        if (transactions.length > 0) {
            console.log(`--- تم العثور على ${transactions.length} تحويل ---`);
            await saveToDatabase(transactions);
        } else {
            console.log('❌ لم يتم العثور على أي تحويلات في الصفحة.');
        }

    } catch (error) {
        if (error.name === 'TimeoutError') {
             console.error('❌ انتهى وقت الانتظار لاختفاء مؤشر التحميل. قد لا يكون هناك تحويلات.');
        } else {
             console.error('⚠️ حدث خطأ غير متوقع:', error.message);
        }
    } finally {
        if (browser) {
            await browser.close();
        }
    }
}

// قراءة الكوكيز من الملف وتشغيل العملية
async function run() {
    try {
        const cookiesData = await fs.readFile(cookiesFilePath, 'utf8');
        const cookies = JSON.parse(cookiesData).cookies;
        scrapeTransactions(cookies);
    } catch (error) {
        console.error('❌ فشل تشغيل السكربت. تأكد من وجود ملف cookies.json.');
    }
}

run();