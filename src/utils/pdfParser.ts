import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  PdfEmployee,
  PdfParseResult,
  PdfPunchRecord,
} from '../types/attendance';
import {
  decodeThaiCrystalPdf,
  hasCrystalReportsSignature,
  normalizeThaiName,
} from './thaiPdfDecoder';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PositionedToken {
  x: number;
  y: number;
  str: string;
}

const EMPLOYEE_ID_REGEX = /^\d{5,8}$/;
const DATE_REGEX = /^(\d{1,2}\/\d{1,2}\/\d{4})$/;
const TIME_REGEX = /^(\d{1,2}:\d{2})$/;
const PAGE_NUM_REGEX = /^\d+\/\d+$/;
const FOOTER_TIMESTAMP_REGEX = /^\d{1,2}\/[A-Za-z]{3}\/\d{4,5}/;

export async function parseAttendancePdf(
  buffer: ArrayBuffer
): Promise<PdfParseResult> {
  const data = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data, verbosity: 0 });
  const doc = await loadingTask.promise;

  // First pass: extract positioned rows per page and detect document-level Crystal Reports Thai font encoding
  const pagesRows: Array<{ pageNum: number; rows: PositionedToken[][] }> = [];
  let isCrystalReportsDoc = false;

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    const rowBuckets = new Map<number, PositionedToken[]>();
    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str.trim();
      if (!str) continue;

      if (!isCrystalReportsDoc && hasCrystalReportsSignature(str)) {
        isCrystalReportsDoc = true;
      }

      const x = Math.round(rawItem.transform[4]);
      const y = Math.round(rawItem.transform[5]);

      let targetKey: number | null = null;
      for (const existingY of rowBuckets.keys()) {
        if (Math.abs(existingY - y) <= 3) {
          targetKey = existingY;
          break;
        }
      }
      if (targetKey === null) {
        rowBuckets.set(y, [{ x, y, str }]);
      } else {
        rowBuckets.get(targetKey)!.push({ x, y, str });
      }
    }

    const sortedYs = Array.from(rowBuckets.keys()).sort((a, b) => b - a);
    const rows = sortedYs.map((y) =>
      rowBuckets.get(y)!.sort((a, b) => a.x - b.x)
    );
    pagesRows.push({ pageNum, rows });
  }

  const employees: PdfEmployee[] = [];
  const employeeById = new Map<string, PdfEmployee>();
  const dateSet = new Set<string>();

  let reportTitle = 'รายงานข้อมูลดิบเวลาปฏิบัติงาน';
  let dateRange = '';
  let currentEmployee: PdfEmployee | null = null;
  let crossPageFixedCount = 0;

  for (const { pageNum, rows } of pagesRows) {
    let seenFirstEmployeeOnPage = false;

    for (const tokens of rows) {
      const joined = tokens.map((t) => t.str).join(' ');

      // Capture report title & Buddhist-era date range from header
      if (joined.includes('รายงาน') || /\d{2}\/\d{2}\/25\d{2}/.test(joined)) {
        const rangeMatch =
          /(\d{1,2}\/\d{1,2}\/\d{4})\s+\S+\s+(\d{1,2}\/\d{1,2}\/\d{4})/.exec(
            joined
          );
        if (rangeMatch && !dateRange) {
          dateRange =
            rangeMatch[1] === rangeMatch[2]
              ? rangeMatch[1]
              : `${rangeMatch[1]} ถึง ${rangeMatch[2]}`;
        }
        if (joined.includes('รายงาน')) {
          reportTitle = decodeThaiCrystalPdf(joined, isCrystalReportsDoc);
        }
        continue;
      }

      // Skip table column headers and page footers
      if (
        tokens.some((t) => FOOTER_TIMESTAMP_REGEX.test(t.str)) ||
        (tokens.length <= 2 && tokens.some((t) => PAGE_NUM_REGEX.test(t.str))) ||
        joined.includes('เวลาแรก') ||
        joined.includes('เวลาส»')
      ) {
        continue;
      }

      const firstToken = tokens[0];

      // Case 1: Employee ID + Name row
      if (firstToken && EMPLOYEE_ID_REGEX.test(firstToken.str) && firstToken.x < 80) {
        seenFirstEmployeeOnPage = true;
        const empId = firstToken.str;
        const rawName = tokens
          .slice(1)
          .map((t) => t.str)
          .join(' ')
          .trim();
        const decodedName = decodeThaiCrystalPdf(rawName, isCrystalReportsDoc);

        let existing = employeeById.get(empId);
        if (!existing) {
          existing = {
            employeeId: empId,
            rawName,
            decodedName,
            normalizedName: normalizeThaiName(decodedName),
            pageNumber: pageNum,
            punches: [],
          };
          employeeById.set(empId, existing);
          employees.push(existing);
        }
        currentEmployee = existing;
        continue;
      }

      // Case 2: Date & Punch Time row (belongs to currentEmployee, including across page breaks!)
      const dateToken = tokens.find((t) => DATE_REGEX.test(t.str));
      if (dateToken && currentEmployee) {
        if (!seenFirstEmployeeOnPage && pageNum > 1) {
          crossPageFixedCount++;
        }

        const timeTokens = tokens.filter((t) => TIME_REGEX.test(t.str));
        let firstTime: string | null = null;
        let lastTime: string | null = null;

        if (timeTokens.length >= 2) {
          firstTime = timeTokens[0].str;
          lastTime = timeTokens[timeTokens.length - 1].str;
        } else if (timeTokens.length === 1) {
          if (timeTokens[0].x > 370) {
            lastTime = timeTokens[0].str;
          } else {
            firstTime = timeTokens[0].str;
          }
        }

        const punch: PdfPunchRecord = {
          date: dateToken.str,
          firstTime,
          lastTime,
          pageNumber: pageNum,
        };

        currentEmployee.punches.push(punch);
        dateSet.add(dateToken.str);
      }
    }
  }

  const dateSortKey = (d: string): string => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d.trim());
    if (!m) return d;
    const rawYear = Number(m[3]);
    const gYear = rawYear > 2400 ? rawYear - 543 : rawYear;
    return `${gYear}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  };
  const availableDates = Array.from(dateSet).sort((a, b) =>
    dateSortKey(a).localeCompare(dateSortKey(b))
  );

  return {
    reportTitle,
    dateRange: dateRange || availableDates[0] || '',
    pageCount: doc.numPages,
    employees,
    availableDates,
    crossPageFixedCount,
  };
}
