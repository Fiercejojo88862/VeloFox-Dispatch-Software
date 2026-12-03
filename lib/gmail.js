'use strict';

const tls = require('node:tls');
const readline = require('node:readline');
const { once } = require('node:events');

async function sendGmail({ user, password, to, subject, text }) {
  const mailbox = /^[^\s<>@]+@[^\s<>@]+$/;
  if (!mailbox.test(user) || !mailbox.test(to)) {
    throw new Error('Invalid Gmail sender or demo recipient');
  }

  const host = 'smtp.gmail.com';
  const socket = tls.connect({ host, port: 465, servername: host });
  socket.setTimeout(10000, () => socket.destroy(new Error('Gmail SMTP timed out')));
  const lines = readline.createInterface({ input: socket, crlfDelay: Infinity });
  const replies = lines[Symbol.asyncIterator]();

  async function expect(code) {
    for (;;) {
      const { value, done } = await replies.next();
      if (done) throw new Error('Gmail closed the SMTP connection');
      const reply = /^(\d{3})([ -])/.exec(value);
      if (!reply) throw new Error('Invalid Gmail SMTP response');
      if (reply[2] === '-') continue;
      if (reply[1] !== code) throw new Error(`Gmail SMTP returned ${reply[1]} (expected ${code})`);
      return;
    }
  }

  async function command(value, code) {
    socket.write(value + '\r\n');
    await expect(code);
  }

  try {
    await once(socket, 'secureConnect');
    await expect('220');
    await command('EHLO localhost', '250');
    const credentials = Buffer.from(`\0${user}\0${password.replace(/\s/g, '')}`).toString('base64');
    await command(`AUTH PLAIN ${credentials}`, '235');
    await command(`MAIL FROM:<${user}>`, '250');
    await command(`RCPT TO:<${to}>`, '250');
    await command('DATA', '354');

    const encodedSubject = Buffer.from(subject).toString('base64');
    const encodedBody = Buffer.from(text).toString('base64').match(/.{1,76}/g) || [];
    await command([
      `From: ${user}`,
      `To: ${to}`,
      `Subject: =?UTF-8?B?${encodedSubject}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      ...encodedBody,
      '.',
    ].join('\r\n'), '250');
    socket.end('QUIT\r\n');
  } finally {
    lines.close();
    if (!socket.writableEnded) socket.destroy();
  }
}

module.exports = { sendGmail };
