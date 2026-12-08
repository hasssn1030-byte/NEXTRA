import crypto from 'node:crypto';

export interface TimeSlot {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMin: number;
  status?: string;
}

export interface LedgerEntryInput {
  id: number;
  teacherId: number;
  teacherName?: string;
  grossAmount: number;
  platformCommission: number;
  paymentFee: number;
  netEarnings: number;
  balanceBucket: 'pending' | 'available' | 'held' | 'in_settlement' | 'paid' | 'reversed';
  eligibilityStatus: string;
}

export interface EarningsBreakdown {
  grossAmount: number;
  discountAmount: number;
  payableAmount: number;
  platformCommission: number;
  paymentFee: number;
  netTeacherEarnings: number;
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function generateStudentCode(sequenceNumber: number, year = new Date().getFullYear()): string {
  const padded = String(Math.max(1, sequenceNumber)).padStart(4, '0');
  return `NX-${year}-${padded}`;
}

export function calculateEarningsBreakdown(
  grossAmount: number,
  discountAmount: number,
  commissionRatePct: number,
  processingFeePct: number
): EarningsBreakdown {
  const safeGross = Math.max(0, roundMoney(grossAmount));
  const safeDiscount = Math.min(safeGross, Math.max(0, roundMoney(discountAmount)));
  const payableAmount = roundMoney(safeGross - safeDiscount);
  const platformCommission = roundMoney((payableAmount * Math.max(0, commissionRatePct)) / 100);
  const paymentFee = roundMoney((payableAmount * Math.max(0, processingFeePct)) / 100);
  const netTeacherEarnings = Math.max(0, roundMoney(payableAmount - platformCommission - paymentFee));

  return {
    grossAmount: safeGross,
    discountAmount: safeDiscount,
    payableAmount,
    platformCommission,
    paymentFee,
    netTeacherEarnings,
  };
}

export function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  if (parts.length !== 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

export function detectScheduleConflict(existingSlots: TimeSlot[], candidate: TimeSlot): boolean {
  const candStart = timeToMinutes(candidate.startTime);
  if (candStart < 0 || candidate.durationMin <= 0) return true;
  const candEnd = candStart + candidate.durationMin;

  for (const slot of existingSlots) {
    if (slot.status === 'cancelled' || slot.status === 'rejected') continue;
    if (slot.date !== candidate.date) continue;
    const slotStart = timeToMinutes(slot.startTime);
    if (slotStart < 0) continue;
    const slotEnd = slotStart + slot.durationMin;
    if (candStart < slotEnd && candEnd > slotStart) {
      return true;
    }
  }
  return false;
}

export interface BalanceSummary {
  pending: number;
  available: number;
  held: number;
  inSettlement: number;
  paid: number;
  reversed: number;
  totalEarned: number;
}

export function computeTeacherBalances(entries: LedgerEntryInput[]): BalanceSummary {
  const summary: BalanceSummary = {
    pending: 0,
    available: 0,
    held: 0,
    inSettlement: 0,
    paid: 0,
    reversed: 0,
    totalEarned: 0,
  };

  for (const entry of entries) {
    const net = roundMoney(entry.netEarnings);
    switch (entry.balanceBucket) {
      case 'pending':
        summary.pending = roundMoney(summary.pending + net);
        break;
      case 'available':
        summary.available = roundMoney(summary.available + net);
        break;
      case 'held':
        summary.held = roundMoney(summary.held + net);
        break;
      case 'in_settlement':
        summary.inSettlement = roundMoney(summary.inSettlement + net);
        break;
      case 'paid':
        summary.paid = roundMoney(summary.paid + net);
        break;
      case 'reversed':
        summary.reversed = roundMoney(summary.reversed + net);
        break;
    }
    if (entry.balanceBucket !== 'reversed') {
      summary.totalEarned = roundMoney(summary.totalEarned + net);
    }
  }

  return summary;
}

export interface TeacherSettlementGroup {
  teacherId: number;
  teacherName: string;
  entryIds: number[];
  lessonCount: number;
  totalGross: number;
  totalCommission: number;
  totalFees: number;
  totalNet: number;
  eligibleForPayout: boolean;
  exceptionReason?: string;
}

export function buildSettlementBatchSummary(
  entries: LedgerEntryInput[],
  minPayoutThreshold: number
): {
  groups: TeacherSettlementGroup[];
  eligibleGroups: TeacherSettlementGroup[];
  excludedGroups: TeacherSettlementGroup[];
  totalGross: number;
  totalCommission: number;
  totalFees: number;
  totalNet: number;
} {
  const byTeacher = new Map<number, TeacherSettlementGroup>();

  for (const entry of entries) {
    if (entry.balanceBucket !== 'available' || entry.eligibilityStatus !== 'eligible') {
      continue;
    }
    const existing = byTeacher.get(entry.teacherId) ?? {
      teacherId: entry.teacherId,
      teacherName: entry.teacherName ?? `Teacher #${entry.teacherId}`,
      entryIds: [],
      lessonCount: 0,
      totalGross: 0,
      totalCommission: 0,
      totalFees: 0,
      totalNet: 0,
      eligibleForPayout: false,
    };
    existing.entryIds.push(entry.id);
    existing.lessonCount += 1;
    existing.totalGross = roundMoney(existing.totalGross + entry.grossAmount);
    existing.totalCommission = roundMoney(existing.totalCommission + entry.platformCommission);
    existing.totalFees = roundMoney(existing.totalFees + entry.paymentFee);
    existing.totalNet = roundMoney(existing.totalNet + entry.netEarnings);
    byTeacher.set(entry.teacherId, existing);
  }

  const groups = Array.from(byTeacher.values()).map((g) => {
    if (g.totalNet < minPayoutThreshold) {
      return {
        ...g,
        eligibleForPayout: false,
        exceptionReason: `Below minimum payout threshold (${minPayoutThreshold})`,
      };
    }
    return { ...g, eligibleForPayout: true };
  });

  const eligibleGroups = groups.filter((g) => g.eligibleForPayout);
  const excludedGroups = groups.filter((g) => !g.eligibleForPayout);

  return {
    groups,
    eligibleGroups,
    excludedGroups,
    totalGross: roundMoney(eligibleGroups.reduce((s, g) => s + g.totalGross, 0)),
    totalCommission: roundMoney(eligibleGroups.reduce((s, g) => s + g.totalCommission, 0)),
    totalFees: roundMoney(eligibleGroups.reduce((s, g) => s + g.totalFees, 0)),
    totalNet: roundMoney(eligibleGroups.reduce((s, g) => s + g.totalNet, 0)),
  };
}

export function validatePayoutStateTransition(params: {
  currentStatus: string;
  nextStatus: string;
  actorId: number;
  transferOperatorId?: number | null;
  settlementApprovedBy?: number | null;
}): { ok: boolean; error?: string } {
  const { currentStatus, nextStatus, actorId, transferOperatorId, settlementApprovedBy } = params;

  const allowedTransitions: Record<string, string[]> = {
    pending: ['processing', 'verification_required', 'rejected', 'failed'],
    processing: ['verification_required', 'failed', 'rejected'],
    verification_required: ['paid', 'rejected', 'partial', 'failed'],
    paid: ['reversed'],
    partial: ['verification_required', 'paid', 'reversed'],
    failed: ['processing', 'pending'],
    rejected: ['pending'],
    reversed: [],
  };

  const allowed = allowedTransitions[currentStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Invalid payout transition from '${currentStatus}' to '${nextStatus}'.`,
    };
  }

  if (nextStatus === 'paid') {
    if (currentStatus !== 'verification_required' && currentStatus !== 'partial') {
      return {
        ok: false,
        error: 'Payout can only become PAID after independent verification.',
      };
    }
    if (transferOperatorId && transferOperatorId === actorId) {
      return {
        ok: false,
        error: 'Segregation of duties violation: Transfer operator cannot verify their own payout.',
      };
    }
    if (settlementApprovedBy && settlementApprovedBy === actorId) {
      return {
        ok: false,
        error: 'Segregation of duties violation: Settlement approver must be separate from payout verifier.',
      };
    }
  }

  return { ok: true };
}

export function hasAdminPermission(userPermissions: string[], requiredPermission: string): boolean {
  if (userPermissions.includes('*')) return true;
  if (userPermissions.includes(requiredPermission)) return true;
  const [domain] = requiredPermission.split(':');
  if (domain && userPermissions.includes(`${domain}:*`)) return true;
  return false;
}

export function isWithinQuietHours(
  currentHHMM: string,
  startHHMM: string | null,
  endHHMM: string | null
): boolean {
  if (!startHHMM || !endHHMM) return false;
  const current = timeToMinutes(currentHHMM);
  const start = timeToMinutes(startHHMM);
  const end = timeToMinutes(endHHMM);
  if (current < 0 || start < 0 || end < 0) return false;
  if (start === end) return false;
  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight quiet hours e.g. 22:00 -> 07:00
  return current >= start || current < end;
}

export function verifyPaymobHmac(concatenatedFields: string, receivedHmac: string, secret: string): boolean {
  if (!secret || !receivedHmac) return false;
  const computed = crypto.createHmac('sha512', secret).update(concatenatedFields).digest('hex');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(receivedHmac.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function validatePasswordStrength(password: string): { ok: boolean; error?: string } {
  if (!password || typeof password !== 'string') {
    return { ok: false, error: 'Password is required.' };
  }
  if (password.trim().length !== password.length) {
    return { ok: false, error: 'Password cannot begin or end with whitespace.' };
  }
  if (password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  return { ok: true };
}

export function generateTemporaryPassword(length = 12): string {
  const safeLen = Math.max(10, Math.min(24, Math.floor(length)));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < safeLen) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function isBookingConfirmedAndPaid(booking: { bookingStatus?: string | null; paymentStatus?: string | null }): boolean {
  const status = String(booking.bookingStatus || '').toLowerCase();
  const payStatus = String(booking.paymentStatus || '').toLowerCase();
  return payStatus === 'paid' && (status === 'confirmed' || status === 'rescheduled' || status === 'completed');
}

export function canJoinLessonClassroom(booking: { bookingStatus?: string | null; paymentStatus?: string | null }): boolean {
  const status = String(booking.bookingStatus || '').toLowerCase();
  const payStatus = String(booking.paymentStatus || '').toLowerCase();
  return payStatus === 'paid' && (status === 'confirmed' || status === 'rescheduled');
}

export function validateTeacherWithdrawal(params: {
  requestedAmount: number;
  availableBalance: number;
  minThreshold: number;
  walletNumber?: string | null;
}): { ok: boolean; normalizedAmount: number; error?: string; errorAr?: string } {
  const wallet = String(params.walletNumber || '').trim();
  if (wallet.length < 5) {
    return {
      ok: false,
      normalizedAmount: 0,
      error: 'Please save your electronic wallet details before requesting a withdrawal.',
      errorAr: 'يرجى حفظ بيانات المحفظة الإلكترونية أولاً قبل طلب سحب الرصيد.',
    };
  }

  const amount = roundMoney(Number(params.requestedAmount));
  const available = roundMoney(Math.max(0, Number(params.availableBalance)));
  const minThreshold = roundMoney(Math.max(1, Number(params.minThreshold) || 100));

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      normalizedAmount: 0,
      error: 'Please enter a valid positive withdrawal amount.',
      errorAr: 'يرجى إدخال مبلغ سحب صحيح أكبر من الصفر.',
    };
  }

  if (amount < minThreshold) {
    return {
      ok: false,
      normalizedAmount: 0,
      error: `Minimum withdrawal amount is ${minThreshold} EGP.`,
      errorAr: `الحد الأدنى لسحب الرصيد هو ${minThreshold} ج.م.`,
    };
  }

  if (amount > available) {
    return {
      ok: false,
      normalizedAmount: 0,
      error: `Requested amount (${amount} EGP) exceeds your available balance (${available} EGP).`,
      errorAr: `المبلغ المطلوب (${amount} ج.م) يتجاوز الرصيد المتاح للسحب (${available} ج.م).`,
    };
  }

  return { ok: true, normalizedAmount: amount };
}

export interface PaymobEnvConfig {
  apiKey?: string | null;
  hmacSecret?: string | null;
  cardIntegrationId?: string | null;
  walletIntegrationId?: string | null;
  iframeId?: string | null;
}

export function isPaymobGatewayReady(
  env: PaymobEnvConfig,
  method: 'card' | 'meeza' | 'vodafone_cash' | 'wallet'
): boolean {
  const apiKey = String(env.apiKey || '').trim();
  const hmacSecret = String(env.hmacSecret || '').trim();
  if (!apiKey || !hmacSecret) return false;

  if (method === 'vodafone_cash' || method === 'wallet') {
    return String(env.walletIntegrationId || '').trim().length > 0;
  }
  return (
    String(env.cardIntegrationId || '').trim().length > 0 &&
    String(env.iframeId || '').trim().length > 0
  );
}

export interface PaymobTransactionPayload {
  success?: unknown;
  pending?: unknown;
  is_voided?: unknown;
  is_refunded?: unknown;
  error_occured?: unknown;
  amount_cents?: unknown;
  currency?: unknown;
  orderId?: unknown;
}

export function isPaymobTransactionVerified(
  tx: PaymobTransactionPayload | null | undefined,
  expectedAmountCents: number,
  expectedOrderId?: string | number | null
): boolean {
  if (!tx) return false;
  if (!Number.isFinite(expectedAmountCents) || expectedAmountCents <= 0) return false;

  const isTrue = (v: unknown) => v === true || v === 'true' || v === 1;
  const isFalse = (v: unknown) => v === false || v === 'false' || v === 0 || v === undefined || v === null;

  if (!isTrue(tx.success)) return false;
  if (isTrue(tx.pending)) return false;
  if (!isFalse(tx.is_voided)) return false;
  if (!isFalse(tx.is_refunded)) return false;
  if (!isFalse(tx.error_occured)) return false;

  const txCents = Number(tx.amount_cents);
  if (!Number.isFinite(txCents) || txCents !== Math.round(expectedAmountCents)) return false;

  if (tx.currency && String(tx.currency).toUpperCase() !== 'EGP') return false;

  if (expectedOrderId !== undefined && expectedOrderId !== null && String(expectedOrderId).trim() !== '') {
    if (String(tx.orderId ?? '').trim() !== String(expectedOrderId).trim()) return false;
  }

  return true;
}

export function normalizeClientIp(rawIp: string | null | undefined): string {
  const first = String(rawIp || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  if (first.startsWith('::ffff:')) {
    return first.slice(7);
  }
  if (first === '::1') {
    return '127.0.0.1';
  }
  return first;
}

export function canRegisterFromIp(
  existingIps: string[],
  candidateIp: string
): { ok: boolean; normalizedIp: string; errorEn?: string; errorAr?: string } {
  const normalizedIp = normalizeClientIp(candidateIp);
  if (!normalizedIp) {
    return { ok: true, normalizedIp: '' };
  }
  const normalizedExisting = existingIps.map((ip) => normalizeClientIp(ip)).filter(Boolean);
  if (normalizedExisting.includes(normalizedIp)) {
    return {
      ok: false,
      normalizedIp,
      errorEn: 'Only one account may be registered from this IP address.',
      errorAr: 'لا يمكن تسجيل أكثر من حساب واحد من نفس عنوان الشبكة (IP).',
    };
  }
  return { ok: true, normalizedIp };
}

export function generateReferralCode(userId: number): string {
  const safeId = Math.max(1, Math.floor(Number(userId) || 1));
  return `NXREF${String(safeId).padStart(4, '0')}`;
}

export function validateWalletAdjustment(params: {
  currentBalance: number;
  direction: 'credit' | 'debit';
  amount: number;
}): {
  ok: boolean;
  delta: number;
  nextBalance: number;
  errorEn?: string;
  errorAr?: string;
} {
  const current = roundMoney(Math.max(0, Number(params.currentBalance) || 0));
  const rawAmount = roundMoney(Number(params.amount));
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return {
      ok: false,
      delta: 0,
      nextBalance: current,
      errorEn: 'Please enter a positive amount greater than zero.',
      errorAr: 'يرجى إدخال مبلغ صحيح أكبر من الصفر.',
    };
  }

  if (params.direction === 'debit') {
    if (rawAmount > current) {
      return {
        ok: false,
        delta: 0,
        nextBalance: current,
        errorEn: `Cannot deduct ${rawAmount} EGP because current available balance is ${current} EGP.`,
        errorAr: `لا يمكن خصم ${rawAmount} ج.م لأن الرصيد الحالي المتاح هو ${current} ج.م فقط.`,
      };
    }
    return {
      ok: true,
      delta: -rawAmount,
      nextBalance: roundMoney(current - rawAmount),
    };
  }

  return {
    ok: true,
    delta: rawAmount,
    nextBalance: roundMoney(current + rawAmount),
  };
}

export function validateStudentWalletPayment(params: {
  walletBalance: number;
  payableAmount: number;
}): {
  ok: boolean;
  nextBalance: number;
  errorEn?: string;
  errorAr?: string;
} {
  const balance = roundMoney(Math.max(0, Number(params.walletBalance) || 0));
  const payable = roundMoney(Number(params.payableAmount));
  if (!Number.isFinite(payable) || payable <= 0) {
    return {
      ok: false,
      nextBalance: balance,
      errorEn: 'Invalid payable amount.',
      errorAr: 'قيمة الحجز غير صالحة للدفع.',
    };
  }
  if (balance < payable) {
    return {
      ok: false,
      nextBalance: balance,
      errorEn: `Insufficient wallet balance (${balance} EGP available, ${payable} EGP required).`,
      errorAr: `رصيد المحفظة غير كافٍ (المتاح ${balance} ج.م والمطلوب ${payable} ج.م).`,
    };
  }
  return {
    ok: true,
    nextBalance: roundMoney(balance - payable),
  };
}

export function calculateReferralRedemption(params: {
  pointsToRedeem: number;
  currentPoints: number;
  pointsPerEgp: number;
  minRedeemPoints?: number;
}): {
  ok: boolean;
  pointsUsed: number;
  egpAmount: number;
  remainingPoints: number;
  errorEn?: string;
  errorAr?: string;
} {
  const currentPoints = Math.max(0, Math.floor(Number(params.currentPoints) || 0));
  const pointsPerEgp = Math.max(1, Math.floor(Number(params.pointsPerEgp) || 1));
  const minRedeemPoints = Math.max(1, Math.floor(Number(params.minRedeemPoints) || 1));
  const requested = Math.floor(Number(params.pointsToRedeem) || 0);

  if (!Number.isFinite(requested) || requested <= 0) {
    return {
      ok: false,
      pointsUsed: 0,
      egpAmount: 0,
      remainingPoints: currentPoints,
      errorEn: 'Please enter a valid number of points to redeem.',
      errorAr: 'يرجى إدخال عدد نقاط صحيح للاستبدال.',
    };
  }
  if (requested < minRedeemPoints) {
    return {
      ok: false,
      pointsUsed: 0,
      egpAmount: 0,
      remainingPoints: currentPoints,
      errorEn: `Minimum points to redeem is ${minRedeemPoints} points.`,
      errorAr: `الحد الأدنى لاستبدال النقاط هو ${minRedeemPoints} نقطة.`,
    };
  }
  if (requested > currentPoints) {
    return {
      ok: false,
      pointsUsed: 0,
      egpAmount: 0,
      remainingPoints: currentPoints,
      errorEn: `You only have ${currentPoints} points available.`,
      errorAr: `رصيدك الحالي من النقاط هو ${currentPoints} نقطة فقط.`,
    };
  }

  const egpAmount = roundMoney(requested / pointsPerEgp);
  if (egpAmount <= 0) {
    return {
      ok: false,
      pointsUsed: 0,
      egpAmount: 0,
      remainingPoints: currentPoints,
      errorEn: `At least ${pointsPerEgp} points are required for 1 EGP.`,
      errorAr: `يتطلب التحويل على الأقل ${pointsPerEgp} نقطة لكل 1 ج.م.`,
    };
  }

  return {
    ok: true,
    pointsUsed: requested,
    egpAmount,
    remainingPoints: currentPoints - requested,
  };
}
