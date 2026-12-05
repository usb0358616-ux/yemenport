import { saveAs } from 'file-saver';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType } from 'docx';
import { toPng } from 'html-to-image';
import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

// Official Header constants based on official sovereign standard
export const OFFICIAL_HEADER = {
  country: 'الجمهورية اليمنية',
  ministry: 'وزارة الداخلية',
  sector: 'رئاسة مصلحة الهجرة والجوازات والجنسية',
  headquarters: 'المركز الرئيسي - العاصمة صنعاء',
  branch: 'الإدارة العامة للمنافذ والرقابة الحدودية',
};

/**
 * Common export utilities for the application.
 */

const COMMON_EXPORT_HEADER_MAP: Record<string, string> = {
  entryDate: 'تاريخ الإدخال',
  dataEntryDate: 'تاريخ الإدخال للبيانات',
  sponsorName: 'اسم الكفيل / الضامن',
  sponsorPhone: 'هاتف الكفيل',
  sponsorNationalId: 'رقم هوية الكفيل',
  sponsorAddress: 'عنوان الكفيل',
  localSponsorName: 'اسم الضامن المحلي',
  localSponsorPhone: 'هاتف الضامن المحلي',
  localSponsorNationalId: 'رقم هوية الضامن المحلي',
  localSponsorAddress: 'عنوان الضامن المحلي',
  sourceFileName: 'اسم الملف المستورد',
  additionalInfo: 'معلومات إضافية',
  notes: 'ملاحظات ومعلومات إضافية',
};

export const exportToExcel = (data: any[], fileName: string) => {
  const normalizedRows = (data || []).map((row) => {
    if (!row || typeof row !== 'object') return row;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      if (k === 'unmappedFields') continue;
      const mappedKey = COMMON_EXPORT_HEADER_MAP[k] || k;
      if (out[mappedKey] === undefined || (out[mappedKey] === '' && v)) {
        out[mappedKey] = Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : v;
      }
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(normalizedRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  XLSX.writeFile(wb, `${fileName}.xlsx`);
};

export const exportToImage = async (elementId: string, fileName: string) => {
  const node = document.getElementById(elementId);
  if (!node) return;
  
  const dataUrl = await toPng(node, { backgroundColor: '#fff' });
  saveAs(dataUrl, `${fileName}.png`);
};

export const exportToPDF = async (elementId: string, fileName: string) => {
  const node = document.getElementById(elementId);
  if (!node) return;

  const dataUrl = await toPng(node, { backgroundColor: '#fff', quality: 0.95 });
  const pdf = new jsPDF('p', 'mm', 'a4');
  const imgProps = pdf.getImageProperties(dataUrl);
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
  
  pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
  pdf.save(`${fileName}.pdf`);
};

export const exportToWord = async (title: string, data: Record<string, any>, fileName: string) => {
  const doc = new Document({
    sections: [
      {
        properties: {} as any,
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: OFFICIAL_HEADER.country, bold: true, size: 28 }),
            ],
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            children: [
              new TextRun({ text: OFFICIAL_HEADER.ministry, size: 24 }),
            ],
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            children: [
              new TextRun({ text: OFFICIAL_HEADER.sector, size: 22 }),
            ],
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            children: [
              new TextRun({ text: OFFICIAL_HEADER.headquarters, size: 20, italics: true }),
            ],
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            children: [
              new TextRun({ text: OFFICIAL_HEADER.branch, size: 22 }),
            ],
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "", spacing: { after: 400 } }),
          new Paragraph({
            children: [
              new TextRun({
                text: title,
                bold: true,
                size: 32,
                underline: {},
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { after: 400 },
          }),
          new Table({
            width: {
              size: 100,
              type: WidthType.PERCENTAGE,
            },
            rows: Object.entries(data).map(([key, value]) => (
              new TableRow({
                children: [
                  new TableCell({
                    children: [new Paragraph({ text: String(value || '-'), alignment: AlignmentType.RIGHT })],
                    width: { size: 70, type: WidthType.PERCENTAGE },
                  }),
                  new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text: key, bold: true })], alignment: AlignmentType.RIGHT })],
                    width: { size: 30, type: WidthType.PERCENTAGE },
                  }),
                ],
              })
            )),
          }),
          new Paragraph({ text: "", spacing: { before: 800 } }),
          new Paragraph({
            children: [
              new TextRun({ text: `تاريخ التصدير: ${new Date().toLocaleDateString('ar-YE')}`, size: 18 }),
            ],
            alignment: AlignmentType.LEFT,
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${fileName}.docx`);
};

export const handlePrint = () => {
  window.print();
};
