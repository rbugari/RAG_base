import crypto from 'crypto';
import path from 'path';
import { Qdrant } from './qdrant.js';
import { Pinecone } from './pinecone.js';

export function getClient(provider) {
  try {
    switch (provider) {
      case 'qdrant':
        return new Qdrant();
      case 'pinecone':
        return new Pinecone();
      default:
        console.error(`Invalid provider: ${provider}. Choose 'qdrant' or 'pinecone'.`);
        // Exit code 2: Invalid parameters
        process.exit(2);
    }
  } catch (error) {
    console.error(`Error initializing client for ${provider}: ${error.message}`);
    // Exit code 3: Missing or invalid credentials
    process.exit(3);
  }
}

export function chunkText({ text, chunkSize, chunkOverlap }) {
  if (chunkOverlap >= chunkSize) {
    throw new Error('chunkOverlap must be smaller than chunkSize.');
  }

  const chunks = [];
  let i = 0;
  while (i < text.length) {
    const end = i + chunkSize;
    chunks.push(text.slice(i, end));
    i += chunkSize - chunkOverlap;
  }
  return chunks;
}

export function getDocId({ filePath, dedupeStrategy, content }) {
  if (dedupeStrategy === 'hash') {
    return crypto.createHash('sha256').update(content).digest('hex');
  }
  // Default is 'name'
  return path.basename(filePath);
}
