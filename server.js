//import express from 'express';
//import fs from 'fs/promises';
//import path from 'path';
//import bodyParser from 'body-parser';
//import jwt from 'jsonwebtoken';
//import nodemailer from 'nodemailer';
//import fetch from 'node-fetch';
//import YooKassa from 'yookassa-ts/lib/yookassa';

const app = express();
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, '..','client')));

// Загрузка из .env
const { JWT_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, EMAIL_USER, EMAIL_PASS, YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY, BASE_URL } = process.env;

const yoo = new YooKassa({ shopId: YOOKASSA_SHOP_ID, secretKey: YOOKASSA_SECRET_KEY });

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: EMAIL_USER, pass: EMAIL_PASS }
});

// Авторизация
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const usersRaw = await fs.readFile(path.join(__dirname, 'users.json'), 'utf-8');
  const users = JSON.parse(usersRaw);
  const user = users.find(u => u.username === username && u.password === password);
  if (!user) return res.status(401).json({ error: 'Неверные данные' });
  const token = jwt.sign({ username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '2h' });
  res.json({ token });
});

// Работа с каталогом (только для админа)
app.get('/api/products', async (req, res) => {
  const raw = await fs.readFile(path.join(__dirname, 'products.json'), 'utf-8');
  res.json(JSON.parse(raw));
});
app.post('/api/products', async (req, res) => {
  // проверка JWT и роли «admin»
  const auth = req.headers.authorization?.split(' ')[1];
  try {
    const payload = jwt.verify(auth, JWT_SECRET);
    if (payload.role !== 'admin') return res.status(403).json({ error: 'Нет доступа' });
  } catch(e) {
    return res.status(401).json({ error: 'Нужна авторизация' });
  }
  const newProducts = req.body.products;
  await fs.writeFile(path.join(__dirname, 'products.json'), JSON.stringify(newProducts, null,2));
  res.json({ ok: true });
});

// Оформление заказа
app.post('/api/order', async (req, res) => {
  const { name, phone, comment, cart } = req.body;
  const total = cart.reduce((sum,i)=>sum + i.price*i.quantity, 0);

  const text = `Новый заказ:
Имя: ${name}
Телефон: ${phone}
Комментарий: ${comment}
${cart.map(i=>`${i.name} × ${i.quantity} шт × ${i.price}₽`).join('\n')}
Итого: ${total}₽
`;

  // Telegram
  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text })
  });

  // Email
  await transporter.sendMail({
    from: `OptFlower <${EMAIL_USER}>`,
    to: EMAIL_USER,
    subject: 'Новый заказ OptFlower',
    text
  });

  // YooKassa: создание платежа
  const payment = await yoo.createPayment({
    amount: { value: total.toFixed(2), currency: 'RUB' },
    payment_method_data: { type: 'bank_card' },
    confirmation: { type: 'redirect', return_url: `${BASE_URL}/client/success.html` },
    description: `Заказ OptFlower – ${name}`
  });

  res.json({ ok: true, paymentUrl: payment.confirmation.confirmation_url });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=>console.log(`Server started on port ${PORT}`));
