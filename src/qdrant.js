import { QdrantClient } from '@qdrant/js-client-rest';

export class Qdrant {
  constructor() {
    if (!process.env.QDRANT_URL || !process.env.QDRANT_API_KEY) {
      throw new Error('QDRANT_URL and QDRANT_API_KEY must be set in the environment variables.');
    }
    this.client = new QdrantClient({
      url: process.env.QDRANT_URL,
      apiKey: process.env.QDRANT_API_KEY,
    });
  }

  async listCollections() {
    try {
      const response = await this.client.getCollections();
      return response.collections.map(c => c.name);
    } catch (error) {
      console.error('Error listing Qdrant collections:', error);
      // Exit code 6: Error in vector provider
      process.exit(6);
    }
  }

  async deleteCollection(name) {
    try {
      const result = await this.client.deleteCollection(name);
      return result;
    } catch (error) {
      if (error.message.includes('Not found')) {
        console.error(`Error: Collection '${name}' not found.`);
      } else {
        console.error(`An error occurred while deleting collection '${name}':`, error.message);
      }
      process.exit(6);
    }
  }

  async ensureCollection(name, dimension) {
    try {
      const collections = await this.listCollections();
      if (!collections.includes(name)) {
        await this.client.createCollection(name, {
          vectors: { size: dimension, distance: 'Cosine' },
        });
        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait for 2 seconds
        
        // Try to create payload index, but don't fail if it doesn't work
        try {
          await this.client.createPayloadIndex(name, {
            field_name: 'doc_id',
            field_type: 'keyword',
          });
          console.log(`Created payload index for collection '${name}'`);
        } catch (indexError) {
          console.log(`Warning: Could not create payload index for '${name}': ${indexError.message}`);
          console.log('Collection will work without index, but filtering may be slower.');
        }
      }
    } catch (error) {
      console.error(`Error ensuring Qdrant collection '${name}':`, error.message);
      process.exit(6);
    }
  }

  async deleteByDocId(collectionName, docId) {
    try {
      const result = await this.client.delete(collectionName, {
        points_selector: {
          filter: {
            must: [
              {
                key: 'doc_id',
                match: {
                  value: docId,
                },
              },
            ],
          },
        },
      });
      console.log(`Deleted ${result.operation_id ? 'points' : 'no points'} for doc_id: ${docId}`);
    } catch (error) {
      // Si el error es porque no hay puntos que eliminar, no es un error crítico
      if (error.message.includes('Not found') || error.message.includes('Bad Request')) {
        console.log(`No existing points found for doc_id: ${docId}`);
      } else {
        console.error(`Error deleting by doc_id in Qdrant:`, error.message);
        process.exit(6);
      }
    }
  }

  async upsert(collectionName, { vectors, chunks, docId, source }) {
    const points = vectors.map((vector, i) => ({
      id: Date.now() + i, // Generate unique numeric ID
      vector: vector,
      payload: {
        doc_id: docId,
        source: source,
        chunk_index: i,
        chunk_size: chunks[i].length,
      },
    }));

    try {
      await this.client.upsert(collectionName, {
        wait: true,
        points: points,
      });
    } catch (error) {
      console.error('Error upserting points to Qdrant:', error.message);
      process.exit(6);
    }
  }
}
