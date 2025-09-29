import { promises as fs } from 'fs';
import path from 'path';
import pdf from 'pdf-parse';
import mammoth from 'mammoth';

// Helper to read PDF data from buffer
async function readPdf(buffer) {
  const data = await pdf(buffer);
  return data.text;
}

export async function parseFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  let buffer;

  try {
    buffer = await fs.readFile(filePath);
  } catch (error) {
    console.error(`Error: File not found at ${filePath}`);
    process.exit(4);
  }

  switch (extension) {
    case '.txt':
    case '.md':
      return buffer.toString('utf-8');

    case '.pdf':
      return readPdf(buffer);

    case '.docx':
      const { value } = await mammoth.extractRawText({ buffer });
      return value;

    default:
      console.error(`Error: Unsupported file format '${extension}'. Supported formats are .pdf, .docx, .txt, .md.`);
      process.exit(4);
  }
}
