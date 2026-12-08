import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateStudentCode,
  calculateEarningsBreakdown,
  detectScheduleConflict,
  computeTeacherBalances,
  buildSettlementBatchSummary,
  validatePayoutStateTransition,
  hasAdminPermission,
  isWithinQuietHours,
  validatePasswordStrength,
  generateTemporaryPassword,
  isBookingConfirmedAndPaid,
  canJoinLessonClassroom,
  validateTeacherWithdrawal,
  isPaymobGatewayReady,
  isPaymobTransactionVerified,
  normalizeClientIp,
  canRegisterFromIp,
  generateReferralCode,
  validateWalletAdjustment,
  validateStudentWalletPayment,
  calculateReferralRedemption,
} from './domain';

test('generateStudentCode formats deterministic student IDs', () => {
  assert.equal(generateStudentCode(1, 2026), 'NX-2026-0001');
  assert.equal(generateStudentCode(142, 2026), 'NX-2026-0142');
});

test('calculateEarningsBreakdown computes commission, fee, and net teacher earnings accurately', () => {
  const res = calculateEarningsBreakdown(500, 50, 15, 2.5);
  assert.equal(res.payableAmount, 450);
  assert.equal(res.platformCommission, 67.5);
  assert.equal(res.paymentFee, 11.25);
  assert.equal(res.netTeacherEarnings, 371.25);
});

test('detectScheduleConflict prevents overlapping lessons and ignores cancelled slots', () => {
  const existing = [
    { date: '2026-12-10', startTime: '14:00', durationMin: 60, status: 'confirmed' },
    { date: '2026-12-10', startTime: '16:00', durationMin: 60, status: 'cancelled' },
  ];
  assert.equal(detectScheduleConflict(existing, { date: '2026-12-10', startTime: '14:30', durationMin: 60 }), true);
  assert.equal(detectScheduleConflict(existing, { date: '2026-12-10', startTime: '15:00', durationMin: 60 }), false);
  assert.equal(detectScheduleConflict(existing, { date: '2026-12-10', startTime: '16:00', durationMin: 60 }), false);
});

test('computeTeacherBalances separates buckets without double counting', () => {
  const balances = computeTeacherBalances([
    { id: 1, teacherId: 2, grossAmount: 200, platformCommission: 30, paymentFee: 5, netEarnings: 165, balanceBucket: 'pending', eligibilityStatus: 'pending' },
    { id: 2, teacherId: 2, grossAmount: 200, platformCommission: 30, paymentFee: 5, netEarnings: 165, balanceBucket: 'available', eligibilityStatus: 'eligible' },
    { id: 3, teacherId: 2, grossAmount: 200, platformCommission: 30, paymentFee: 5, netEarnings: 165, balanceBucket: 'in_settlement', eligibilityStatus: 'eligible' },
    { id: 4, teacherId: 2, grossAmount: 200, platformCommission: 30, paymentFee: 5, netEarnings: 165, balanceBucket: 'paid', eligibilityStatus: 'eligible' },
    { id: 5, teacherId: 2, grossAmount: 200, platformCommission: 30, paymentFee: 5, netEarnings: 165, balanceBucket: 'reversed', eligibilityStatus: 'refunded' },
  ]);
  assert.equal(balances.pending, 165);
  assert.equal(balances.available, 165);
  assert.equal(balances.inSettlement, 165);
  assert.equal(balances.paid, 165);
  assert.equal(balances.reversed, 165);
  assert.equal(balances.totalEarned, 660);
});

test('buildSettlementBatchSummary enforces minimum threshold and groups by teacher', () => {
  const summary = buildSettlementBatchSummary(
    [
      { id: 1, teacherId: 10, teacherName: 'Dr. Tariq', grossAmount: 300, platformCommission: 45, paymentFee: 7.5, netEarnings: 247.5, balanceBucket: 'available', eligibilityStatus: 'eligible' },
      { id: 2, teacherId: 10, teacherName: 'Dr. Tariq', grossAmount: 300, platformCommission: 45, paymentFee: 7.5, netEarnings: 247.5, balanceBucket: 'available', eligibilityStatus: 'eligible' },
      { id: 3, teacherId: 11, teacherName: 'Ms. Salma', grossAmount: 100, platformCommission: 15, paymentFee: 2.5, netEarnings: 82.5, balanceBucket: 'available', eligibilityStatus: 'eligible' },
    ],
    200
  );
  assert.equal(summary.eligibleGroups.length, 1);
  assert.equal(summary.excludedGroups.length, 1);
  assert.equal(summary.totalNet, 495);
});

test('validatePayoutStateTransition enforces segregation of duties and verification before PAID', () => {
  // Cannot jump directly from pending to paid
  const direct = validatePayoutStateTransition({
    currentStatus: 'pending',
    nextStatus: 'paid',
    actorId: 99,
    transferOperatorId: 50,
  });
  assert.equal(direct.ok, false);

  // Transfer operator cannot verify their own payout
  const selfVerify = validatePayoutStateTransition({
    currentStatus: 'verification_required',
    nextStatus: 'paid',
    actorId: 50,
    transferOperatorId: 50,
  });
  assert.equal(selfVerify.ok, false);

  // Independent reviewer succeeds
  const valid = validatePayoutStateTransition({
    currentStatus: 'verification_required',
    nextStatus: 'paid',
    actorId: 99,
    transferOperatorId: 50,
    settlementApprovedBy: 40,
  });
  assert.equal(valid.ok, true);
});

test('hasAdminPermission supports Super Admin wildcard and scoped permissions', () => {
  assert.equal(hasAdminPermission(['*'], 'finance:approve'), true);
  assert.equal(hasAdminPermission(['finance:view', 'finance:approve'], 'finance:approve'), true);
  assert.equal(hasAdminPermission(['finance:view'], 'finance:approve'), false);
});

test('isWithinQuietHours handles daytime and overnight windows', () => {
  assert.equal(isWithinQuietHours('23:30', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('06:15', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('14:00', '22:00', '07:00'), false);
});

test('validatePasswordStrength and generateTemporaryPassword enforce password rules', () => {
  assert.equal(validatePasswordStrength('short').ok, false);
  assert.equal(validatePasswordStrength(' paddedPass1 ').ok, false);
  assert.equal(validatePasswordStrength('ValidPass123!').ok, true);

  const temp1 = generateTemporaryPassword(12);
  const temp2 = generateTemporaryPassword(12);
  assert.equal(temp1.length, 12);
  assert.notEqual(temp1, temp2);
  assert.equal(validatePasswordStrength(temp1).ok, true);
  assert.match(temp1, /[A-Z]/);
  assert.match(temp1, /[a-z]/);
  assert.match(temp1, /[0-9]/);
});

test('isBookingConfirmedAndPaid and canJoinLessonClassroom block unpaid bookings', () => {
  assert.equal(isBookingConfirmedAndPaid({ bookingStatus: 'pending_payment', paymentStatus: 'pending' }), false);
  assert.equal(isBookingConfirmedAndPaid({ bookingStatus: 'confirmed', paymentStatus: 'pending' }), false);
  assert.equal(isBookingConfirmedAndPaid({ bookingStatus: 'confirmed', paymentStatus: 'paid' }), true);
  assert.equal(canJoinLessonClassroom({ bookingStatus: 'pending_payment', paymentStatus: 'pending' }), false);
  assert.equal(canJoinLessonClassroom({ bookingStatus: 'completed', paymentStatus: 'paid' }), false);
  assert.equal(canJoinLessonClassroom({ bookingStatus: 'confirmed', paymentStatus: 'paid' }), true);
});

test('validateTeacherWithdrawal enforces wallet, min threshold, and available balance', () => {
  assert.equal(
    validateTeacherWithdrawal({ requestedAmount: 200, availableBalance: 500, minThreshold: 100, walletNumber: '' }).ok,
    false
  );
  assert.equal(
    validateTeacherWithdrawal({ requestedAmount: 50, availableBalance: 500, minThreshold: 100, walletNumber: '01001234567' }).ok,
    false
  );
  assert.equal(
    validateTeacherWithdrawal({ requestedAmount: 600, availableBalance: 500, minThreshold: 100, walletNumber: '01001234567' }).ok,
    false
  );
  const valid = validateTeacherWithdrawal({ requestedAmount: 250.555, availableBalance: 500, minThreshold: 100, walletNumber: '01001234567' });
  assert.equal(valid.ok, true);
  assert.equal(valid.normalizedAmount, 250.56);
});

test('isPaymobGatewayReady requires live gateway credentials for card and wallet', () => {
  assert.equal(isPaymobGatewayReady({}, 'card'), false);
  assert.equal(isPaymobGatewayReady({ apiKey: 'k', hmacSecret: 'h', cardIntegrationId: '123' }, 'card'), false);
  assert.equal(isPaymobGatewayReady({ apiKey: 'k', hmacSecret: 'h', cardIntegrationId: '123', iframeId: '456' }, 'card'), true);
  assert.equal(isPaymobGatewayReady({ apiKey: 'k', hmacSecret: 'h', cardIntegrationId: '123', iframeId: '456' }, 'vodafone_cash'), false);
  assert.equal(isPaymobGatewayReady({ apiKey: 'k', hmacSecret: 'h', walletIntegrationId: '789' }, 'vodafone_cash'), true);
});

test('isPaymobTransactionVerified blocks pending, failed, voided, refunded, or mismatched amount transactions', () => {
  assert.equal(isPaymobTransactionVerified({ success: false, pending: false, amount_cents: 28000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: true, amount_cents: 28000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: false, is_voided: true, amount_cents: 28000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: false, is_refunded: true, amount_cents: 28000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: false, error_occured: true, amount_cents: 28000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: false, amount_cents: 10000 }, 28000), false);
  assert.equal(isPaymobTransactionVerified({ success: true, pending: false, amount_cents: 28000, orderId: '999' }, 28000, '111'), false);
  assert.equal(
    isPaymobTransactionVerified(
      { success: true, pending: false, is_voided: false, is_refunded: false, error_occured: false, amount_cents: 28000, currency: 'EGP', orderId: '111' },
      28000,
      '111'
    ),
    true
  );
});

test('normalizeClientIp and canRegisterFromIp block duplicate registrations from same IP', () => {
  assert.equal(normalizeClientIp('::ffff:192.168.1.20, 10.0.0.1'), '192.168.1.20');
  assert.equal(normalizeClientIp('::1'), '127.0.0.1');
  assert.equal(canRegisterFromIp(['192.168.1.20'], '::ffff:192.168.1.20').ok, false);
  assert.equal(canRegisterFromIp(['192.168.1.20'], '192.168.1.21').ok, true);
  assert.equal(canRegisterFromIp(['', '192.168.1.20'], '10.0.0.5').ok, true);
});

test('generateReferralCode generates deterministic student promo codes', () => {
  assert.equal(generateReferralCode(7), 'NXREF0007');
  assert.equal(generateReferralCode(1245), 'NXREF1245');
});

test('validateWalletAdjustment handles credits, debits, and prevents negative balances', () => {
  const credit = validateWalletAdjustment({ currentBalance: 100, direction: 'credit', amount: 150 });
  assert.equal(credit.ok, true);
  assert.equal(credit.delta, 150);
  assert.equal(credit.nextBalance, 250);

  const overdraft = validateWalletAdjustment({ currentBalance: 80, direction: 'debit', amount: 120 });
  assert.equal(overdraft.ok, false);

  const debit = validateWalletAdjustment({ currentBalance: 200, direction: 'debit', amount: 75.5 });
  assert.equal(debit.ok, true);
  assert.equal(debit.delta, -75.5);
  assert.equal(debit.nextBalance, 124.5);
});

test('validateStudentWalletPayment validates sufficient wallet balance', () => {
  assert.equal(validateStudentWalletPayment({ walletBalance: 150, payableAmount: 200 }).ok, false);
  const ok = validateStudentWalletPayment({ walletBalance: 350, payableAmount: 200 });
  assert.equal(ok.ok, true);
  assert.equal(ok.nextBalance, 150);
});

test('calculateReferralRedemption converts points to wallet EGP using configurable ratio', () => {
  assert.equal(
    calculateReferralRedemption({ pointsToRedeem: 5, currentPoints: 100, pointsPerEgp: 10, minRedeemPoints: 10 }).ok,
    false
  );
  assert.equal(
    calculateReferralRedemption({ pointsToRedeem: 150, currentPoints: 100, pointsPerEgp: 10, minRedeemPoints: 10 }).ok,
    false
  );
  const res = calculateReferralRedemption({ pointsToRedeem: 100, currentPoints: 150, pointsPerEgp: 10, minRedeemPoints: 10 });
  assert.equal(res.ok, true);
  assert.equal(res.egpAmount, 10);
  assert.equal(res.remainingPoints, 50);
});
