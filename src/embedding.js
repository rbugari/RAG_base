import OpenAI from 'openai';

let openai;

function getOpenAIClient() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY must be set in the environment variables.');
  }
  if (!openai) {
    openai = new OpenAI();
  }
  return openai;
}

export async function generateEmbeddings({ chunks, model }) {
  const client = getOpenAIClient();

  try {
    const response = await client.embeddings.create({
      model: model,
      input: chunks,
    });

    const vectors = response.data.map(d => d.embedding);
    const dimension = vectors[0]?.length;

    if (!dimension) {
      throw new Error('Could not determine embedding dimension.');
    }

    return { vectors, dimension };

  } catch (error) {
    console.error(`Error generating embeddings with model ${model}:`, error.message);
    // Exit code 5: Error in embeddings provider
    process.exit(5);
  }
}
