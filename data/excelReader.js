const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

function getExcelData(filePath, sheetName) {
  const resolvedPath = path.resolve(filePath);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Excel file not found: ${resolvedPath}`);
  }

  const workbook = XLSX.readFile(resolvedPath);
  const targetSheetName = sheetName || workbook.SheetNames[0];

  if (!targetSheetName) {
    throw new Error(`No sheets found in Excel file: ${resolvedPath}`);
  }

  const sheet = workbook.Sheets[targetSheetName];

  if (!sheet) {
    throw new Error(
      `Sheet "${targetSheetName}" not found in ${resolvedPath}. Available sheets: ${workbook.SheetNames.join(', ')}`
    );
  }

  const data = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  const nonEmptyRows = data.filter((row) =>
    Object.values(row).some((value) => String(value).trim() !== '')
  );

  if (nonEmptyRows.length === 0) {
    throw new Error(
      `No data rows found in sheet "${targetSheetName}" (${resolvedPath}). Add a header row and at least one data row.`
    );
  }

  return nonEmptyRows;
}

module.exports = { getExcelData };