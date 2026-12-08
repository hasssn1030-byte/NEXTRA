import test from 'node:test';
import assert from 'node:assert/strict';
import { detectOffPlatformContact, maskSensitiveExcerpt } from './antiCircumvention';

test('allows normal educational conversation, dates, prices, and NEXORA reference IDs', () => {
  const safeMessages = [
    'Hello teacher, can we review algebra chapter 4 tomorrow at 17:00?',
    'مرحباً أستاذ، هل يمكننا مراجعة الدرس الرابع من الرياضيات غداً الساعة 5 مساءً؟',
    'Please check booking BK-2026-4812 and receipt RCPT-2026-99102 for student NX-2026-0001.',
    'سعر الحصة 250 ج.م، والحل الصحيح للمعادلة هو 1245 على 5 يساوي 249.',
  ];
  for (const msg of safeMessages) {
    const res = detectOffPlatformContact(msg);
    assert.equal(res.blocked, false, `Expected safe message to pass: ${msg}`);
  }
});

test('blocks direct, Arabic-Indic, obfuscated, and spoken phone numbers', () => {
  const cases = [
    'كلمني على 01012345678',
    'رقمي ٠١٠٠٩٩٨٨٧٧٦',
    'Call me at 0 1 0 - 1 2 3 4 - 5 6 7 8',
    'My number is +20 122 333 4455',
    'صفر واحد صفر واحد اتنين تلاتة أربعة خمسة',
  ];
  for (const msg of cases) {
    const res = detectOffPlatformContact(msg);
    assert.equal(res.blocked, true, `Expected phone attempt to be blocked: ${msg}`);
    assert.ok(res.categories.includes('phone_number'));
  }
});

test('blocks direct and obfuscated email addresses', () => {
  const direct = detectOffPlatformContact('Email me at teacher.name@gmail.com');
  assert.equal(direct.blocked, true);
  assert.ok(direct.categories.includes('email_address'));

  const obfuscated = detectOffPlatformContact('Send to ahmed at gmail dot com');
  assert.equal(obfuscated.blocked, true);
  assert.ok(obfuscated.categories.includes('email_address'));
});

test('blocks social handles, WhatsApp/Telegram/Zoom/Meet mentions, and external links', () => {
  const socialCases = [
    'تواصل معي واتساب',
    'ابعتلي على التليجرام @ahmed_tutor',
    'Join my private zoom meeting zoom.us/j/998877',
    'https://wa.me/201001112233',
    'Add me on Instagram or Snapchat',
    'نتواصل برا المنصة لو سمحت',
  ];
  for (const msg of socialCases) {
    const res = detectOffPlatformContact(msg);
    assert.equal(res.blocked, true, `Expected off-platform contact to be blocked: ${msg}`);
  }
});

test('allows clean educational resource URLs when allowEducationalUrls=true while blocking chat/social URLs', () => {
  const safeResource = detectOffPlatformContact('https://cdn.nexora-academy.edu/files/physics-ch1.pdf', {
    allowEducationalUrls: true,
  });
  assert.equal(safeResource.blocked, false);

  const whatsappLink = detectOffPlatformContact('https://wa.me/201001112233', {
    allowEducationalUrls: true,
  });
  assert.equal(whatsappLink.blocked, true);
  assert.ok(whatsappLink.categories.includes('external_link'));

  const meetLink = detectOffPlatformContact('https://meet.google.com/abc-defg-hij', {
    allowEducationalUrls: true,
  });
  assert.equal(meetLink.blocked, true);
});

test('maskSensitiveExcerpt redacts phone digits, emails, links, and @handles cleanly', () => {
  const masked = maskSensitiveExcerpt('Call 01012345678 or mail testuser@gmail.com or @myhandle');
  assert.equal(masked.includes('01012345678'), false);
  assert.equal(masked.includes('testuser@gmail.com'), false);
  assert.equal(masked.includes('@myhandle'), false);
  assert.ok(masked.includes('010****78'));
});
