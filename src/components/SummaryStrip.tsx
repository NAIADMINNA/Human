import type {
  AttendanceStatus,
  AttendanceSummary,
  AuditMode,
} from '../types/attendance';

export type StatusFilter = 'all' | 'pending_action' | AttendanceStatus | 'present_any';

interface SummaryStripProps {
  summary: AttendanceSummary;
  auditMode: AuditMode;
  activeFilter: StatusFilter;
  onSelectFilter: (filter: StatusFilter) => void;
}

export function SummaryStrip({
  summary,
  auditMode,
  activeFilter,
  onSelectFilter,
}: SummaryStripProps) {
  const isMorning = auditMode === 'morning';

  const items: Array<{
    key: StatusFilter;
    label: string;
    value: number;
    subtext: string;
    accentClass: string;
    activeBarClass: string;
  }> = [
    {
      key: 'all',
      label: 'บุคลากรตาม Excel',
      value: summary.totalExcel,
      subtext: `พบใน PDF ${summary.totalPdf} คน`,
      accentClass: 'text-[#144382]',
      activeBarClass: 'bg-[#2680F3]',
    },
    {
      key: 'on_time',
      label: isMorning ? 'เข้างานทันเวลา (เช้า)' : 'มาปกติตรงเวลา',
      value: summary.onTime,
      subtext: `${summary.totalExcel ? Math.round((summary.onTime / summary.totalExcel) * 100) : 0}% ของทั้งหมด`,
      accentClass: 'text-emerald-600',
      activeBarClass: 'bg-emerald-500',
    },
    {
      key: 'late',
      label: isMorning ? 'มาสายตอนเช้า' : 'มาสาย',
      value: summary.late,
      subtext: 'สแกนเกินเวลาเข้างานที่กำหนด',
      accentClass: 'text-amber-600',
      activeBarClass: 'bg-amber-500',
    },
    {
      key: 'incomplete_scan',
      label: isMorning ? 'ไม่พบสแกนเช้า' : 'สแกนไม่ครบ (1 ครั้ง)',
      value: summary.incompleteScan,
      subtext: isMorning ? 'พบเฉพาะสแกนช่วงบ่าย/เย็น' : 'ต้องตรวจสอบ/บันทึกชี้แจง',
      accentClass: 'text-orange-600',
      activeBarClass: 'bg-orange-500',
    },
    {
      key: 'no_scan',
      label: 'ช่องเวลาว่างใน PDF',
      value: summary.noScan,
      subtext: 'มีชื่อใน PDF แต่ไม่มีเวลา (ลา/ลืมสแกน)',
      accentClass: 'text-rose-600',
      activeBarClass: 'bg-rose-500',
    },
    {
      key: 'not_in_pdf',
      label: 'ไม่มีชื่อในไฟล์ PDF',
      value: summary.notInPdf,
      subtext: 'มีใน Excel แต่ไม่ปรากฏใน PDF',
      accentClass: 'text-[#52749C]',
      activeBarClass: 'bg-sky-400',
    },
  ];

  return (
    <section
      aria-label="สรุปสถิติการมาปฏิบัติงาน"
      className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5"
    >
      {items.map((item) => {
        const isSelected = activeFilter === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() =>
              onSelectFilter(isSelected && item.key !== 'all' ? 'all' : item.key)
            }
            className={`relative overflow-hidden text-left px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              isSelected ? 'clay-subcard-active' : 'clay-subcard'
            }`}
          >
            {isSelected && (
              <span
                aria-hidden="true"
                className={`absolute inset-x-4 top-0 h-[3px] rounded-b-full ${item.activeBarClass}`}
              />
            )}
            <div className="text-xs font-medium text-[#4A709B] truncate">
              {item.label}
            </div>
            <div
              className={`mt-1.5 font-display text-3xl font-bold font-mono tabular-nums tracking-tight ${item.accentClass}`}
            >
              {item.value}
            </div>
            <div className="mt-1 text-[11px] text-[#5C80A8] truncate">
              {item.subtext}
            </div>
          </button>
        );
      })}
    </section>
  );
}
