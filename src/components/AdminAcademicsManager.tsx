import React, { useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Check,
  CreditCard,
  Edit3,
  GraduationCap,
  LifeBuoy,
  MessageSquareQuote,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { StatusText } from './NexoraBrand';
import { apiFetch } from '../lib/api';

interface AdminAcademicsManagerProps {
  lang: 'ar' | 'en';
  opsData: Record<string, unknown> | null;
  onReload: () => void;
  flash: (type: 'ok' | 'err', text: string) => void;
}

type SubView = 'all' | 'stages_grades' | 'subjects' | 'bookings' | 'plans_reviews' | 'support';

export function AdminAcademicsManager({ lang, opsData, onReload, flash }: AdminAcademicsManagerProps) {
  const isAr = lang === 'ar';
  const [subView, setSubView] = useState<SubView>('all');

  const stages = (opsData?.stages || []) as Array<Record<string, unknown>>;
  const grades = (opsData?.grades || []) as Array<Record<string, unknown>>;
  const subjects = (opsData?.subjects || []) as Array<Record<string, unknown>>;
  const subjectRequests = (opsData?.subjectRequests || []) as Array<Record<string, unknown>>;
  const bookings = (opsData?.bookings || []) as Array<Record<string, unknown>>;
  const reviews = (opsData?.reviews || []) as Array<Record<string, unknown>>;
  const subscriptions = (opsData?.subscriptions || []) as Array<Record<string, unknown>>;
  const tickets = (opsData?.tickets || []) as Array<Record<string, unknown>>;

  // Stage state
  const [newStage, setNewStage] = useState({ nameEn: '', nameAr: '', sortOrder: 10 });
  const [editingStageId, setEditingStageId] = useState<number | null>(null);
  const [stageDraft, setStageDraft] = useState({ nameEn: '', nameAr: '', active: true });

  // Grade state
  const [newGrade, setNewGrade] = useState({ stageId: Number(stages[0]?.id || 1), nameEn: '', nameAr: '', sortOrder: 10 });
  const [editingGradeId, setEditingGradeId] = useState<number | null>(null);
  const [gradeDraft, setGradeDraft] = useState({ stageId: 1, nameEn: '', nameAr: '' });

  // Subject state
  const [newSubject, setNewSubject] = useState({ nameEn: '', nameAr: '', category: 'Core' });
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [subjectDraft, setSubjectDraft] = useState({ nameEn: '', nameAr: '', category: 'Core', active: true });

  // Booking reschedule & status state
  const [rescheduleDraft, setRescheduleDraft] = useState<Record<number, { date: string; time: string }>>({});

  // Subscription state
  const [newPlan, setNewPlan] = useState({ nameEn: '', nameAr: '', price: 199, durationDays: 30, featuresText: 'Full access, Priority booking' });
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planDraft, setPlanDraft] = useState({ nameEn: '', nameAr: '', price: 199, durationDays: 30, active: true });

  // Support ticket state
  const [ticketDraft, setTicketDraft] = useState<Record<number, { status: string; resolution: string }>>({});

  const showSection = (target: Exclude<SubView, 'all'>) => subView === 'all' || subView === target;

  const subTabs: Array<{ id: SubView; label: string }> = [
    { id: 'all', label: isAr ? 'عرض الكل' : 'All Modules' },
    { id: 'stages_grades', label: isAr ? 'المراحل والصفوف' : 'Stages & Grades' },
    { id: 'subjects', label: isAr ? 'المواد وطلبات المواد' : 'Subjects & Requests' },
    { id: 'bookings', label: isAr ? 'الحجوزات والمواعيد' : 'Bookings' },
    { id: 'plans_reviews', label: isAr ? 'الباقات والتقييمات' : 'Plans & Reviews' },
    { id: 'support', label: isAr ? 'تذاكر الدعم الفني' : 'Support Tickets' },
  ];

  return (
    <div className="space-y-6">
      {/* Sub-module Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#173D6A]">
            {isAr ? 'التحكم المستقل بالمناهج والعمليات' : 'Independent Academics & Operations Controls'}
          </h2>
          <p className="text-xs text-slate-500">
            {isAr
              ? 'إدارة منفصلة لكل من المراحل الدراسية، الصفوف، المواد، الحجوزات، الباقات، التقييمات والدعم.'
              : 'Control stages, grades, subjects, bookings, subscription plans, reviews, and support tickets independently.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubView(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                subView === t.id ? 'bg-[#173D6A] text-white' : 'bg-[#F5F7FA] text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* STAGES & GRADES */}
      {showSection('stages_grades') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Stages */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[#3185D8]" />
              <span>{isAr ? `المراحل الدراسية (${stages.length})` : `Educational Stages (${stages.length})`}</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void apiFetch('/api/admin/stages', { method: 'POST', body: JSON.stringify(newStage) })
                  .then(() => {
                    setNewStage({ nameEn: '', nameAr: '', sortOrder: stages.length + 1 });
                    flash('ok', isAr ? 'تمت إضافة المرحلة الدراسية.' : 'Stage added.');
                    onReload();
                  })
                  .catch((err) => flash('err', err instanceof Error ? err.message : 'Failed to add stage.'));
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
            >
              <input
                type="text"
                required
                placeholder={isAr ? 'الاسم بالعربية' : 'Arabic Name'}
                value={newStage.nameAr}
                onChange={(e) => setNewStage({ ...newStage, nameAr: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="text"
                required
                placeholder={isAr ? 'الاسم بالإنجليزية' : 'English Name'}
                value={newStage.nameEn}
                onChange={(e) => setNewStage({ ...newStage, nameEn: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <button type="submit" className="px-3 py-2 rounded-xl bg-[#173D6A] text-white font-bold inline-flex items-center justify-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة مرحلة' : 'Add Stage'}</span>
              </button>
            </form>

            <div className="space-y-2 text-xs">
              {stages.map((st) => {
                const sid = Number(st.id);
                const isEditing = editingStageId === sid;
                return (
                  <div key={sid} className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200/80">
                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={stageDraft.nameAr}
                          onChange={(e) => setStageDraft({ ...stageDraft, nameAr: e.target.value })}
                          className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={stageDraft.nameEn}
                          onChange={(e) => setStageDraft({ ...stageDraft, nameEn: e.target.value })}
                          className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <label className="inline-flex items-center gap-1 font-semibold">
                          <input
                            type="checkbox"
                            checked={stageDraft.active}
                            onChange={(e) => setStageDraft({ ...stageDraft, active: e.target.checked })}
                          />
                          <span>{isAr ? 'نشطة' : 'Active'}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/api/admin/stages/${sid}`, {
                              method: 'PATCH',
                              body: JSON.stringify(stageDraft),
                            }).then(() => {
                              setEditingStageId(null);
                              flash('ok', isAr ? 'تم تحديث المرحلة.' : 'Stage updated.');
                              onReload();
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#269B69] text-white font-bold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isAr ? 'حفظ' : 'Save'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStageId(null)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#173D6A]">{String(st.name_ar)}</p>
                          <p className="text-[11px] text-slate-500">{String(st.name_en)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusText
                            status={st.active ? 'success' : 'danger'}
                            label={st.active ? (isAr ? 'نشطة' : 'ACTIVE') : isAr ? 'معطلة' : 'INACTIVE'}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStageId(sid);
                              setStageDraft({
                                nameAr: String(st.name_ar || ''),
                                nameEn: String(st.name_en || ''),
                                active: Boolean(st.active),
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] font-semibold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{isAr ? 'تعديل' : 'Edit'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Grades */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[#269B69]" />
              <span>{isAr ? `الصفوف الدراسية (${grades.length})` : `Grade Levels (${grades.length})`}</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void apiFetch('/api/admin/grades', { method: 'POST', body: JSON.stringify(newGrade) })
                  .then(() => {
                    setNewGrade((p) => ({ ...p, nameEn: '', nameAr: '', sortOrder: grades.length + 1 }));
                    flash('ok', isAr ? 'تمت إضافة الصف الدراسي.' : 'Grade added.');
                    onReload();
                  })
                  .catch((err) => flash('err', err instanceof Error ? err.message : 'Failed to add grade.'));
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs"
            >
              <select
                value={newGrade.stageId}
                onChange={(e) => setNewGrade({ ...newGrade, stageId: Number(e.target.value) })}
                className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
              >
                {stages.map((s) => (
                  <option key={String(s.id)} value={String(s.id)}>
                    {isAr ? String(s.name_ar) : String(s.name_en)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder={isAr ? 'اسم الصف بالعربية' : 'Arabic Name'}
                value={newGrade.nameAr}
                onChange={(e) => setNewGrade({ ...newGrade, nameAr: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="text"
                required
                placeholder={isAr ? 'اسم الصف بالإنجليزية' : 'English Name'}
                value={newGrade.nameEn}
                onChange={(e) => setNewGrade({ ...newGrade, nameEn: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <button type="submit" className="px-3 py-2 rounded-xl bg-[#269B69] text-white font-bold inline-flex items-center justify-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة صف' : 'Add Grade'}</span>
              </button>
            </form>

            <div className="space-y-2 max-h-[340px] overflow-y-auto text-xs pe-1">
              {grades.map((g) => {
                const gid = Number(g.id);
                const isEditing = editingGradeId === gid;
                return (
                  <div key={gid} className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200/80">
                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={gradeDraft.stageId}
                          onChange={(e) => setGradeDraft({ ...gradeDraft, stageId: Number(e.target.value) })}
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white"
                        >
                          {stages.map((s) => (
                            <option key={String(s.id)} value={String(s.id)}>
                              {isAr ? String(s.name_ar) : String(s.name_en)}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={gradeDraft.nameAr}
                          onChange={(e) => setGradeDraft({ ...gradeDraft, nameAr: e.target.value })}
                          className="flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={gradeDraft.nameEn}
                          onChange={(e) => setGradeDraft({ ...gradeDraft, nameEn: e.target.value })}
                          className="flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/api/admin/grades/${gid}`, {
                              method: 'PATCH',
                              body: JSON.stringify(gradeDraft),
                            }).then(() => {
                              setEditingGradeId(null);
                              flash('ok', isAr ? 'تم تحديث الصف.' : 'Grade updated.');
                              onReload();
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#269B69] text-white font-bold"
                        >
                          {isAr ? 'حفظ' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingGradeId(null)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#173D6A]">
                            {String(g.name_ar)} · <span className="font-normal text-slate-500">{String(g.name_en)}</span>
                          </p>
                          <p className="text-[11px] text-[#3185D8] font-semibold">
                            {isAr ? String(g.stage_name_ar) : String(g.stage_name_en)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGradeId(gid);
                            setGradeDraft({
                              stageId: Number(g.stage_id),
                              nameAr: String(g.name_ar || ''),
                              nameEn: String(g.name_en || ''),
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUBJECTS & SUBJECT REQUESTS */}
      {showSection('subjects') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#3185D8]" />
            <span>{isAr ? `إدارة المواد الدراسية (${subjects.length})` : `Subjects & Curriculum (${subjects.length})`}</span>
          </h3>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void apiFetch('/api/admin/subjects', { method: 'POST', body: JSON.stringify(newSubject) })
                .then(() => {
                  setNewSubject({ nameEn: '', nameAr: '', category: 'Core' });
                  flash('ok', isAr ? 'تمت إضافة المادة الدراسية.' : 'Subject added.');
                  onReload();
                })
                .catch((err) => flash('err', err instanceof Error ? err.message : 'Failed to add subject.'));
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs"
          >
            <input
              type="text"
              required
              placeholder={isAr ? 'اسم المادة بالإنجليزية' : 'English Name'}
              value={newSubject.nameEn}
              onChange={(e) => setNewSubject({ ...newSubject, nameEn: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200"
            />
            <input
              type="text"
              required
              placeholder={isAr ? 'اسم المادة بالعربية' : 'Arabic Name'}
              value={newSubject.nameAr}
              onChange={(e) => setNewSubject({ ...newSubject, nameAr: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200"
            />
            <input
              type="text"
              placeholder={isAr ? 'التصنيف (أساسي / لغات...)' : 'Category'}
              value={newSubject.category}
              onChange={(e) => setNewSubject({ ...newSubject, category: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#173D6A] text-white font-bold inline-flex items-center justify-center gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة مادة' : 'Add Subject'}</span>
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {subjects.map((s) => {
              const sid = Number(s.id);
              const isEditing = editingSubjectId === sid;
              return (
                <div key={sid} className="p-3.5 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-2">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={subjectDraft.nameAr}
                        onChange={(e) => setSubjectDraft({ ...subjectDraft, nameAr: e.target.value })}
                        placeholder="Arabic Name"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                      <input
                        type="text"
                        value={subjectDraft.nameEn}
                        onChange={(e) => setSubjectDraft({ ...subjectDraft, nameEn: e.target.value })}
                        placeholder="English Name"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={subjectDraft.category}
                          onChange={(e) => setSubjectDraft({ ...subjectDraft, category: e.target.value })}
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <label className="inline-flex items-center gap-1 font-semibold">
                          <input
                            type="checkbox"
                            checked={subjectDraft.active}
                            onChange={(e) => setSubjectDraft({ ...subjectDraft, active: e.target.checked })}
                          />
                          <span>{isAr ? 'نشطة' : 'Active'}</span>
                        </label>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingSubjectId(null)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600"
                        >
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/api/admin/subjects/${sid}`, {
                              method: 'PATCH',
                              body: JSON.stringify(subjectDraft),
                            }).then(() => {
                              setEditingSubjectId(null);
                              flash('ok', isAr ? 'تم تعديل المادة.' : 'Subject updated.');
                              onReload();
                            })
                          }
                          className="px-3 py-1 rounded-lg bg-[#269B69] text-white font-bold"
                        >
                          {isAr ? 'حفظ' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#173D6A]">{String(s.name_ar)}</p>
                          <p className="text-slate-500">
                            {String(s.name_en)} · <span className="text-[#3185D8]">{String(s.category)}</span>
                          </p>
                        </div>
                        <StatusText
                          status={s.active ? 'success' : 'danger'}
                          label={s.active ? (isAr ? 'مفعلة' : 'ON') : isAr ? 'معطلة' : 'OFF'}
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSubjectId(sid);
                            setSubjectDraft({
                              nameAr: String(s.name_ar || ''),
                              nameEn: String(s.name_en || ''),
                              category: String(s.category || 'Core'),
                              active: Boolean(s.active),
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/api/admin/subjects/${sid}`, { method: 'DELETE' })
                              .then(() => {
                                flash('ok', isAr ? 'تم حذف المادة.' : 'Subject deleted.');
                                onReload();
                              })
                              .catch((err) => flash('err', err instanceof Error ? err.message : 'Cannot delete subject.'))
                          }
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 bg-white hover:bg-red-50"
                          aria-label={isAr ? `حذف ${String(s.name_ar)}` : `Delete ${String(s.name_en)}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {subjectRequests.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <h4 className="text-sm font-bold text-[#173D6A]">
                {isAr ? `طلبات إضافة مواد من المعلمين (${subjectRequests.length})` : `Teacher Subject Requests (${subjectRequests.length})`}
              </h4>
              {subjectRequests.map((sr) => (
                <div key={String(sr.id)} className="p-3 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-[#173D6A]">
                      {String(sr.subject_name)} — {String(sr.teacher_name)}
                    </p>
                    <p className="text-slate-500">{String(sr.status).toUpperCase()}</p>
                  </div>
                  {sr.status === 'pending' && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch(`/api/admin/subject-requests/${String(sr.id)}/review`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'approved' }),
                          }).then(() => {
                            flash('ok', isAr ? 'تمت الموافقة وإضافة المادة.' : 'Subject request approved.');
                            onReload();
                          })
                        }
                        className="px-3 py-1 rounded-lg bg-[#269B69] text-white font-semibold"
                      >
                        {isAr ? 'موافقة' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch(`/api/admin/subject-requests/${String(sr.id)}/review`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'rejected' }),
                          }).then(() => {
                            flash('ok', isAr ? 'تم رفض الطلب.' : 'Subject request rejected.');
                            onReload();
                          })
                        }
                        className="px-3 py-1 rounded-lg border border-red-200 text-red-700 font-semibold"
                      >
                        {isAr ? 'رفض' : 'Reject'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BOOKINGS */}
      {showSection('bookings') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#3185D8]" />
            <span>{isAr ? `إدارة الحجوزات والمواعيد (${bookings.length})` : `Bookings & Reschedule Administration (${bookings.length})`}</span>
          </h3>
          {bookings.length === 0 ? (
            <p className="text-xs text-slate-500">{isAr ? 'لا توجد حجوزات حالياً.' : 'No bookings recorded yet.'}</p>
          ) : (
            bookings.map((b) => {
              const bid = Number(b.id);
              const draft = rescheduleDraft[bid] || { date: String(b.lesson_date), time: String(b.start_time) };
              return (
                <div key={bid} className="p-3.5 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-[#173D6A]">
                      {String(b.booking_ref)} · {isAr ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} ({String(b.student_name)} →{' '}
                      {String(b.teacher_name)})
                    </p>
                    <p className="font-mono-num text-slate-600 mt-0.5">
                      {String(b.lesson_date)} {String(b.start_time)} · {String(b.booking_status).toUpperCase()} · {String(b.payment_status).toUpperCase()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={draft.date}
                      onChange={(e) => setRescheduleDraft({ ...rescheduleDraft, [bid]: { ...draft, date: e.target.value } })}
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white"
                    />
                    <input
                      type="time"
                      value={draft.time}
                      onChange={(e) => setRescheduleDraft({ ...rescheduleDraft, [bid]: { ...draft, time: e.target.value } })}
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/bookings/${bid}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ lessonDate: draft.date, startTime: draft.time }),
                        }).then(() => {
                          flash('ok', isAr ? 'تم إعادة جدولة الحصة وإرسال إشعار واتساب.' : 'Booking rescheduled & WhatsApp alert sent.');
                          onReload();
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#3185D8] text-white font-semibold"
                    >
                      {isAr ? 'تعديل الموعد' : 'Reschedule'}
                    </button>
                    <select
                      value={String(b.booking_status)}
                      onChange={(e) =>
                        void apiFetch(`/api/admin/bookings/${bid}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ bookingStatus: e.target.value }),
                        }).then(() => {
                          flash('ok', isAr ? 'تم تحديث حالة الحجز.' : 'Booking status updated.');
                          onReload();
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                    >
                      <option value="confirmed">{isAr ? 'مؤكد' : 'Confirmed'}</option>
                      <option value="completed">{isAr ? 'مكتمل' : 'Completed'}</option>
                      <option value="rescheduled">{isAr ? 'معاد جدولته' : 'Rescheduled'}</option>
                      <option value="disputed">{isAr ? 'متنازع عليه' : 'Disputed'}</option>
                      <option value="cancelled">{isAr ? 'ملغي' : 'Cancelled'}</option>
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUBSCRIPTIONS & REVIEWS */}
      {showSection('plans_reviews') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Subscription Plans */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#3185D8]" />
              <span>{isAr ? `باقات الاشتراك (${subscriptions.length})` : `Subscription Plans (${subscriptions.length})`}</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void apiFetch('/api/admin/subscriptions', {
                  method: 'POST',
                  body: JSON.stringify({
                    nameEn: newPlan.nameEn,
                    nameAr: newPlan.nameAr,
                    price: newPlan.price,
                    durationDays: newPlan.durationDays,
                    features: newPlan.featuresText.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                }).then(() => {
                  setNewPlan({ nameEn: '', nameAr: '', price: 199, durationDays: 30, featuresText: 'Full access, Priority booking' });
                  flash('ok', isAr ? 'تمت إضافة الباقة.' : 'Subscription plan created.');
                  onReload();
                });
              }}
              className="grid grid-cols-2 gap-2 text-xs"
            >
              <input
                type="text"
                required
                placeholder={isAr ? 'اسم الباقة بالعربية' : 'Arabic Plan Name'}
                value={newPlan.nameAr}
                onChange={(e) => setNewPlan({ ...newPlan, nameAr: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="text"
                required
                placeholder={isAr ? 'اسم الباقة بالإنجليزية' : 'English Plan Name'}
                value={newPlan.nameEn}
                onChange={(e) => setNewPlan({ ...newPlan, nameEn: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                type="number"
                required
                placeholder={isAr ? 'السعر (ج.م)' : 'Price (EGP)'}
                value={newPlan.price}
                onChange={(e) => setNewPlan({ ...newPlan, price: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
              />
              <input
                type="number"
                required
                placeholder={isAr ? 'المدة بالأيام' : 'Duration (Days)'}
                value={newPlan.durationDays}
                onChange={(e) => setNewPlan({ ...newPlan, durationDays: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
              />
              <button type="submit" className="col-span-2 px-4 py-2 rounded-xl bg-[#173D6A] text-white font-bold">
                {isAr ? 'إضافة باقة اشتراك جديدة' : 'Create Subscription Plan'}
              </button>
            </form>

            <div className="space-y-2 text-xs">
              {subscriptions.map((pl) => {
                const pid = Number(pl.id);
                const isEditing = editingPlanId === pid;
                return (
                  <div key={pid} className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200/80">
                    {isEditing ? (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={planDraft.nameAr}
                          onChange={(e) => setPlanDraft({ ...planDraft, nameAr: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={planDraft.nameEn}
                          onChange={(e) => setPlanDraft({ ...planDraft, nameEn: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="number"
                          value={planDraft.price}
                          onChange={(e) => setPlanDraft({ ...planDraft, price: Number(e.target.value) })}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-num"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1 font-semibold">
                            <input
                              type="checkbox"
                              checked={planDraft.active}
                              onChange={(e) => setPlanDraft({ ...planDraft, active: e.target.checked })}
                            />
                            <span>{isAr ? 'مفعلة' : 'Active'}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              void apiFetch(`/api/admin/subscriptions/${pid}`, {
                                method: 'PATCH',
                                body: JSON.stringify(planDraft),
                              }).then(() => {
                                setEditingPlanId(null);
                                flash('ok', isAr ? 'تم تحديث الباقة.' : 'Plan updated.');
                                onReload();
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white font-bold"
                          >
                            {isAr ? 'حفظ' : 'Save'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#173D6A]">
                            {String(pl.name_ar)} · <span className="text-slate-500 font-normal">{String(pl.name_en)}</span>
                          </p>
                          <p className="font-mono-num text-slate-600">
                            {Number(pl.price)} EGP / {Number(pl.duration_days)} {isAr ? 'يوم' : 'days'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusText status={pl.active ? 'success' : 'danger'} label={pl.active ? 'ON' : 'OFF'} />
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlanId(pid);
                              setPlanDraft({
                                nameAr: String(pl.name_ar || ''),
                                nameEn: String(pl.name_en || ''),
                                price: Number(pl.price || 0),
                                durationDays: Number(pl.duration_days || 30),
                                active: Boolean(pl.active),
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] font-semibold"
                          >
                            {isAr ? 'تعديل' : 'Edit'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Reviews Moderation */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <MessageSquareQuote className="w-4 h-4 text-amber-500" />
              <span>{isAr ? `مراقبة التقييمات (${reviews.length})` : `Reviews Moderation (${reviews.length})`}</span>
            </h3>
            <div className="space-y-2 max-h-[420px] overflow-y-auto text-xs pe-1">
              {reviews.length === 0 ? (
                <p className="text-slate-500">{isAr ? 'لا توجد تقييمات بعد.' : 'No reviews submitted yet.'}</p>
              ) : (
                reviews.map((rev) => {
                  const rid = Number(rev.id);
                  return (
                    <div key={rid} className="p-3 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-bold text-[#173D6A]">
                          {String(rev.student_name)} → {String(rev.teacher_name)} · ⭐ {Number(rev.rating)}/5
                        </p>
                        <p className="text-slate-600">{String(rev.comment || '—')}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusText
                          status={rev.status === 'approved' ? 'success' : rev.status === 'hidden' ? 'danger' : 'warning'}
                          label={String(rev.status || 'approved').toUpperCase()}
                        />
                        {rev.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              void apiFetch(`/api/admin/reviews/${rid}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'approved' }),
                              }).then(onReload)
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#269B69] text-white font-semibold"
                          >
                            {isAr ? 'إظهار' : 'Approve'}
                          </button>
                        )}
                        {rev.status !== 'hidden' && (
                          <button
                            type="button"
                            onClick={() =>
                              void apiFetch(`/api/admin/reviews/${rid}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'hidden' }),
                              }).then(onReload)
                            }
                            className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold"
                          >
                            {isAr ? 'إخفاء' : 'Hide'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUPPORT TICKETS */}
      {showSection('support') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-[#3185D8]" />
            <span>{isAr ? `تذاكر الدعم الفني (${tickets.length})` : `Support Tickets (${tickets.length})`}</span>
          </h3>
          {tickets.length === 0 ? (
            <p className="text-xs text-slate-500">{isAr ? 'لا توجد تذاكر دعم مفتوحة.' : 'No support tickets.'}</p>
          ) : (
            tickets.map((t) => {
              const tid = Number(t.id);
              const td = ticketDraft[tid] || { status: String(t.status), resolution: String(t.resolution || '') };
              return (
                <div key={tid} className="p-3.5 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-[#173D6A]">
                      {String(t.ticket_ref)} · {String(t.subject)} ({String(t.user_name)})
                    </p>
                    <p className="text-slate-600">{String(t.description)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={td.status}
                      onChange={(e) => setTicketDraft({ ...ticketDraft, [tid]: { ...td, status: e.target.value } })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                    >
                      <option value="open">{isAr ? 'مفتوحة' : 'Open'}</option>
                      <option value="in_progress">{isAr ? 'قيد المعالجة' : 'In Progress'}</option>
                      <option value="resolved">{isAr ? 'تم الحل' : 'Resolved'}</option>
                      <option value="closed">{isAr ? 'مغلقة' : 'Closed'}</option>
                    </select>
                    <input
                      type="text"
                      placeholder={isAr ? 'ملاحظة الحل' : 'Resolution note'}
                      value={td.resolution}
                      onChange={(e) => setTicketDraft({ ...ticketDraft, [tid]: { ...td, resolution: e.target.value } })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/support/${tid}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: td.status || 'resolved', resolution: td.resolution || 'Updated by Admin' }),
                        }).then(() => {
                          flash('ok', isAr ? 'تم تحديث التذكرة.' : 'Ticket updated.');
                          onReload();
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white font-semibold"
                    >
                      {isAr ? 'حفظ التحديث' : 'Update Ticket'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
