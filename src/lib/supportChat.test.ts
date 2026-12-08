import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectHumanSupportIntent,
  parseSupportAiResponse,
  getSupportChatStatusLabel,
} from './supportChat.ts';

test('detectHumanSupportIntent identifies Arabic and English human agent requests', () => {
  assert.equal(detectHumanSupportIntent('أريد التحدث مع خدمة عملاء بشرية'), true);
  assert.equal(detectHumanSupportIntent('ممكن اكلم موظف خدمة العملاء؟'), true);
  assert.equal(detectHumanSupportIntent('عايز اتكلم مع مسؤول المنصة'), true);
  assert.equal(detectHumanSupportIntent('Can I speak to a human agent please?'), true);
  assert.equal(detectHumanSupportIntent('Transfer me to customer service rep'), true);
  assert.equal(detectHumanSupportIntent('Connect me to a real person'), true);
});

test('detectHumanSupportIntent allows normal AI inquiries without triggering false handoff', () => {
  assert.equal(detectHumanSupportIntent('ما هي مواعيد الحصص المتاحة؟'), false);
  assert.equal(detectHumanSupportIntent('كيف يمكنني حجز حصة رياضيات؟'), false);
  assert.equal(detectHumanSupportIntent('How do Paymob payments and refunds work?'), false);
});

test('parseSupportAiResponse extracts [HANDOFF_REQUIRED] cleanly', () => {
  const res1 = parseSupportAiResponse('[HANDOFF_REQUIRED] جاري تحويلك الآن إلى أحد مسؤولي خدمة العملاء.');
  assert.equal(res1.handoffRequested, true);
  assert.equal(res1.cleanReply, 'جاري تحويلك الآن إلى أحد مسؤولي خدمة العملاء.');

  const res2 = parseSupportAiResponse('يمكنك حجز الحصة من تبويب اكتشاف المعلمين.');
  assert.equal(res2.handoffRequested, false);
  assert.equal(res2.cleanReply, 'يمكنك حجز الحصة من تبويب اكتشاف المعلمين.');
});

test('getSupportChatStatusLabel separates Arabic and English strictly', () => {
  assert.equal(getSupportChatStatusLabel('waiting_human', 'ar'), 'بانتظار دخول مسؤول خدمة العملاء');
  assert.equal(getSupportChatStatusLabel('human_active', 'en'), 'Connected to Live Support');
});
