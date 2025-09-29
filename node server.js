// Function to get all cookies and format them for Playwright
function getCookies() {
  return document.cookie.split(';').map(cookie => {
    const parts = cookie.trim().split('=');
    const name = parts[0];
    const value = parts.slice(1).join('=');
    return {
      name,
      value,
      domain: window.location.hostname,
      path: '/',
      expires: -1, 
      httpOnly: false,
      secure: true,
      sameSite: 'Lax'
    };
  });
}

const cookies = getCookies();
const webhookUrl = 'http://localhost:3000/webhook';

fetch(webhookUrl, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ cookies: cookies }),
})
.then(response => response.json())
.then(data => {
  console.log('Success:', data);
})
.catch((error) => {
  console.error('Error:', error);
});


