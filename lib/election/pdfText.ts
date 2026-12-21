// jsPDF reverses Persian text but puts brackets in the wrong place, so
// "کل رأی‌دهندگان (نفر)" printed as "(کل رأی‌دهندگان )نفر". In Persian text a
// bracketed part becomes "- …" instead, which prints in the right order.
export const pdfText = (text: string) =>
  /[\u0600-\u06FF]/.test(text) ? text.replace(/\s*\(([^()]*)\)/g, " - $1").trim() : text;
