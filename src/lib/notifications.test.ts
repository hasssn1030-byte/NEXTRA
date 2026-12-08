import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getUnreadNotificationCount,
  localizeLessonType,
  localizeMaterialType,
  localizeStatusLabel,
  localizeWalletProvider,
  markNotificationsReadLocally,
  shouldPlayNotificationSound,
} from './notifications';

test('counts only unread notifications and hides badge once read', () => {
  const list = [
    { id: 1, is_read: 0, title_ar: 'إشعار 1' },
    { id: 2, is_read: 1, title_ar: 'إشعار 2' },
    { id: 3, is_read: 0, title_ar: 'إشعار 3' },
  ];

  assert.equal(getUnreadNotificationCount(list), 2);

  const readList = markNotificationsReadLocally(list);
  assert.equal(getUnreadNotificationCount(readList), 0);
  assert.equal(readList.length, 3);
});

test('plays notification sound only when unread count strictly increases', () => {
  assert.equal(shouldPlayNotificationSound(null, 2), false);
  assert.equal(shouldPlayNotificationSound(0, 0), false);
  assert.equal(shouldPlayNotificationSound(2, 2), false);
  assert.equal(shouldPlayNotificationSound(2, 1), false);
  assert.equal(shouldPlayNotificationSound(0, 1), true);
  assert.equal(shouldPlayNotificationSound(1, 3), true);
});

test('strict bilingual formatters avoid mixing Arabic and English characters', () => {
  const arStatus = localizeStatusLabel('pending_payment', 'ar');
  const enStatus = localizeStatusLabel('pending_payment', 'en');
  assert.equal(/[A-Za-z]/.test(arStatus), false);
  assert.equal(/[\u0600-\u06FF]/.test(enStatus), false);

  const arProvider = localizeWalletProvider('Vodafone Cash', 'ar');
  assert.equal(arProvider, 'فودافون كاش');
  assert.equal(/[A-Za-z]/.test(arProvider), false);

  const arMaterial = localizeMaterialType('pdf', 'ar');
  assert.equal(/[A-Za-z]/.test(arMaterial), false);
  assert.equal(localizeMaterialType('pdf', 'en'), 'PDF Document');

  assert.equal(localizeLessonType('group', 'ar'), 'جماعية');
  assert.equal(localizeLessonType('individual', 'en'), '1-on-1');
});
