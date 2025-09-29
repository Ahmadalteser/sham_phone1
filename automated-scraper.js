const { chromium } = require('playwright');
const fs = require('fs').promises;
const path = require('path');

const cookiesFilePath = path.join(__dirname, 'cookies.json');
const transactionsFilePath = path.join(__dirname, 'transactions.json');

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
        
        // انتظار اختفاء مؤشر التحميل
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
            
            // **منطق حفظ البيانات في ملف JSON**
            let existingTransactions = [];
            try {
                const data = await fs.readFile(transactionsFilePath, 'utf8');
                existingTransactions = JSON.parse(data);
            } catch (readError) {
                if (readError.code !== 'ENOENT') {
                    console.error('⚠️ خطأ في قراءة ملف transactions.json، سيتم إنشاء ملف جديد.');
                }
            }

            const newTransactions = transactions.filter(newTxn => 
                !existingTransactions.some(existingTxn => existingTxn.transaction_id === newTxn.transaction_id)
            );

            if (newTransactions.length > 0) {
                const updatedTransactions = [...existingTransactions, ...newTransactions];
                await fs.writeFile(transactionsFilePath, JSON.stringify(updatedTransactions, null, 2));
                console.log(`✅ تم إضافة ${newTransactions.length} تحويل جديد إلى ملف transactions.json`);
            } else {
                console.log('❌ لا توجد تحويلات جديدة لإضافتها.');
            }
            
        } else {
            console.log('❌ لم يتم العثور على أي تحويلات في الصفحة.');
        }

    } catch (error) {
        console.error('⚠️ حدث خطأ غير متوقع:', error.message);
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