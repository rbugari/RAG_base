import { Pinecone as PineconeClient } from '@pinecone-database/pinecone';

export class Pinecone {
  constructor() {
    if (!process.env.PINECONE_API_KEY) {
      throw new Error('PINECONE_API_KEY must be set in the environment variables.');
    }
    this.client = new PineconeClient({
      apiKey: process.env.PINECONE_API_KEY,
    });
  }

  async listCollections() {
    try {
      const response = await this.client.listIndexes();
      if (!response || !response.indexes) {
        return [];
      }
      return response.indexes.map(i => i.name);
    } catch (error) {
      console.error('Error listing Pinecone indexes:', error);
      // Exit code 6: Error in vector provider
      process.exit(6);
    }
  }

  async deleteCollection(name) {
    try {
      await this.client.deleteIndex(name);
      return true;
    } catch (error) {
        console.error(`An error occurred while deleting index '${name}':`, error.message);
        process.exit(6);
    }
  }

  async ensureCollection(name, dimension) {
    try {
      const indexes = await this.listCollections();
      if (!indexes.includes(name)) {
        console.log(`Creating Pinecone index '${name}' with dimension ${dimension}...`);
        await this.client.createIndex({
          name: name,
          dimension: dimension,
          metric: 'cosine',
          spec: {
            serverless: {
              cloud: process.env.PINECONE_CLOUD || 'aws',
              region: process.env.PINECONE_REGION || 'us-east-1',
            }
          }
        });
        // This is a simplified wait. For production, a more robust polling mechanism is needed.
        console.log('Waiting for index to be ready...');
        await new Promise(resolve => setTimeout(resolve, 8000));
      }
    } catch (error) {
      console.error(`Error ensuring Pinecone index '${name}':`, error.message);
      process.exit(6);
    }
  }

  async deleteByDocId(collectionName, docId, namespace) {
    try {
      const index = this.client.index(collectionName);
      const ns = index.namespace(namespace || '');

      let allKeys = [];
      let paginationToken;
      do {
        const result = await ns.listPaginated({ prefix: `${docId}__`, limit: 100, paginationToken });
        if (result.vectors) {
          allKeys.push(...result.vectors.map(v => v.id));
        }
        paginationToken = result.pagination?.next;
      } while (paginationToken);

      if (allKeys.length > 0) {
        console.log(`Deleting ${allKeys.length} old vectors for doc_id '${docId}'...`);
        for (let i = 0; i < allKeys.length; i += 100) {
          const batch = allKeys.slice(i, i + 100);
          await ns.deleteMany(batch);
        }
      } else {
        console.log(`No existing vectors found for doc_id: ${docId}`);
      }
    } catch (error) {
      // Si el error es de API key o permisos, no es crítico para el primer push
      if (error.message.includes('API key') || error.message.includes('rejected')) {
        console.log(`Warning: Could not delete existing vectors for '${docId}': ${error.message}`);
        console.log('Proceeding with upsert (may create duplicates if document already exists).');
      } else {
        console.error(`Error deleting by doc_id in Pinecone:`, error.message);
        process.exit(6);
      }
    }
  }

  async upsert(collectionName, { vectors, chunks, docId, source, namespace }) {
    const index = this.client.index(collectionName);
    const ns = index.namespace(namespace || '');

    const pineconeVectors = vectors.map((vector, i) => ({
      id: `${docId}__${i}`,
      values: vector,
      metadata: {
        doc_id: docId,
        source: source,
        chunk_index: i,
        chunk_size: chunks[i].length,
      },
    }));

    try {
      // Upsert in batches of a reasonable size
      for (let i = 0; i < pineconeVectors.length; i += 100) {
        const batch = pineconeVectors.slice(i, i + 100);
        await ns.upsert(batch);
      }
    } catch (error) {
      console.error('Error upserting vectors to Pinecone:', error.message);
      process.exit(6);
    }
  }
}
