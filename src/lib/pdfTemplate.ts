import jsPDF from 'jspdf';
import { format } from 'date-fns';
import { getLogoDataUrl } from './logo';

interface PdfHeaderOptions {
  doc: jsPDF;
  title: string;
  leftBoxLines: string[];
  rightBoxLines: { label: string; value: string }[];
}

export const setupPdfHeader = async ({ doc, title, leftBoxLines, rightBoxLines }: PdfHeaderOptions): Promise<number> => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // 1. Title Block (Grey Slanted Banner) - scales with portrait or landscape A4
  const titleWidth = contentWidth * 0.637;
  doc.setFillColor(230, 230, 235);
  doc.lines(
    [[titleWidth, 0], [-10, 20], [-(titleWidth - 10), 0], [0, -20]],
    margin,
    10,
    [1, 1],
    'F',
    true
  );
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(0, 0, 0);
  doc.text(title.toUpperCase(), 24, 23);

  // 2. Logo
  try {
    const logoData = await getLogoDataUrl();
    doc.addImage(logoData, 'PNG', pageWidth - margin - 40, 5, 40, 40);
  } catch (err) {
    console.warn('Failed to load logo:', err);
  }

  // 3. Info Boxes - Moved down to start at Y=50 so Logo (ending at Y=45) is clear
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.5);

  const boxY = 50;
  const hasRightBox = rightBoxLines.length > 0;
  // Header summaries have grown (delivered, truck fuel, payments, closing),
  // so size the boxes to their content instead of clipping the last line.
  const leftBoxHeight = 8 + Math.max(0, leftBoxLines.length - 1) * 7 + 8;
  const rightBoxHeight = 10 + Math.max(0, rightBoxLines.length - 1) * 8 + 8;
  const boxHeight = Math.max(45, leftBoxHeight, hasRightBox ? rightBoxHeight : 0);

  // Left Box (full width when there is no right-hand summary box)
  const leftWidth = hasRightBox ? contentWidth * 0.4945 : contentWidth;
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, boxY, leftWidth, boxHeight, 3, 3);
  let leftLineY = boxY + 8;

  leftBoxLines.forEach((line) => {
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(line, margin + 4, leftLineY);
    leftLineY += 7;
  });

  // Right Box — tinted panel matching the coloured table summaries in the app.
  if (hasRightBox) {
    const rightWidth = contentWidth * 0.4725;
    const rightX = margin + contentWidth - rightWidth;
    doc.setFillColor(240, 242, 255);
    doc.setDrawColor(99, 102, 241);
    doc.roundedRect(rightX, boxY, rightWidth, boxHeight, 3, 3, 'FD');
    let rightLineY = boxY + 10;

    rightBoxLines.forEach(line => {
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);
      doc.text(line.label, rightX + 4, rightLineY);
      doc.text(line.value, rightX + 39, rightLineY);
      rightLineY += 8;
    });
    doc.setTextColor(0, 0, 0);
  }

  // Returns the Y position after the boxes
  return boxY + boxHeight + 8;
};

export const addPdfStamp = (doc: jsPDF, cx: number, cy: number, date: Date) => {
  const originalDrawColor = doc.getDrawColor();
  const originalTextColor = doc.getTextColor();
  const originalLineWidth = doc.getLineWidth();

  // Stamp Color: Blue
  doc.setDrawColor(20, 50, 150);
  doc.setTextColor(20, 50, 150);
  
  // Ellipses for oval shape
  doc.setLineWidth(0.6);
  doc.ellipse(cx, cy, 30, 20);
  doc.setLineWidth(0.3);
  doc.ellipse(cx, cy, 22, 13);
  doc.ellipse(cx, cy, 29.3, 19.3); // slight double border for outer

  const drawCurvedText = (text: string, rx: number, ry: number, startAngle: number, endAngle: number, isBottom: boolean) => {
    const chars = text.split("");
    const angleStep = (endAngle - startAngle) / (chars.length - 1);
    for (let i = 0; i < chars.length; i++) {
      const angle = startAngle + i * angleStep;
      const rad = (angle * Math.PI) / 180;
      const x = cx + rx * Math.cos(rad);
      const y = cy + ry * Math.sin(rad);
      
      const dx = -rx * Math.sin(rad);
      const dy = ry * Math.cos(rad);
      const tangentAngle = Math.atan2(dy, dx) * (180 / Math.PI);
      
      let textRot = -tangentAngle;
      if (isBottom) textRot = -(tangentAngle + 180);
      
      doc.text(chars[i], x, y, {
        angle: textRot,
        align: "center",
        baseline: "middle"
      });
    }
  };

  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  drawCurvedText("LORUK ENERGY", 26, 16.5, 210, 330, false);
  
  doc.setFontSize(8);
  drawCurvedText("P.O Box 342-30600.", 26, 16.5, 145, 35, true); 
  
  // Stars
  doc.setFontSize(12);
  doc.text("*", cx - 25, cy, { align: "center", baseline: "middle" });
  doc.text("*", cx + 25, cy, { align: "center", baseline: "middle" });

  // Inside content
  // Date (red color)
  doc.setTextColor(200, 30, 30);
  doc.setFontSize(10);
  const dateStr = format(date, 'dd MMM yyyy').toUpperCase();
  doc.text(dateStr, cx, cy - 3, { align: "center" });

  // Signature (just a blue cursive/scribble)
  doc.setDrawColor(20, 50, 150);
  doc.setLineWidth(0.4);
  // draw a small scribble across
  doc.lines([[0, 0], [4, -4], [3, 2], [5, -2], [4, 4], [6, -3], [2, 1]], cx - 12, cy + 3, [1, 1]);

  // Tel
  doc.setTextColor(20, 50, 150);
  doc.setFontSize(7);
  doc.setFont("helvetica", "normal");
  doc.text("Tel: +254726 962 226", cx, cy + 9, { align: "center" });

  // Restore colors
  doc.setDrawColor(originalDrawColor);
  doc.setTextColor(originalTextColor);
  doc.setLineWidth(originalLineWidth);
};

export const addPdfFooter = (doc: jsPDF, finalY: number, station?: string, poBox?: string) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - 28;

  // Stamp (45) + footer banner (22) + spacing need ~75mm, so start a fresh
  // page when the table ends too close to the bottom edge.
  if (finalY + 75 > pageHeight) {
    doc.addPage();
    finalY = 20;
  }
  
  // Draw Stamp
  const stampCx = pageWidth - 60; // keep to the right side on both orientations
  const stampCy = finalY + 25;
  addPdfStamp(doc, stampCx, stampCy, new Date());
  
  finalY = stampCy + 28; // set finalY for the footer banner below the stamp
  
  const bannerWidth = contentWidth * 0.77;
  doc.setFillColor(245, 245, 245);
  doc.lines(
    [[bannerWidth, 0], [-10, 20], [-(bannerWidth - 10), 0], [0, -20]],
    14,
    finalY,
    [1, 1],
    'F',
    true
  );
  doc.rect(14, finalY, contentWidth, 22, 'F');
  
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(50, 50, 50);
  const disclaimer = "This statement is assumed correct and accurate unless notice of disagreement accompanied by reconciliation.";
  
  // @ts-ignore
  const disclaimerLines = doc.splitTextToSize(disclaimer, contentWidth - 7);
  doc.text(disclaimerLines, 18, finalY + 7);

  // Station and PO Box info
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  
  const displayStation = station ? station : "Loruk Energy Limited";
  const displayPoBox = poBox ? poBox : "P.O BOX 342";
  
  doc.text(`${displayStation} | ${displayPoBox}`, 18, finalY + 15);
};
