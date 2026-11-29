import { describe, expect, it } from 'vitest';
import { renderCitation, renderContext, type Citation } from '../src/rag/cite';
import type { IndexedChunk } from '../src/rag/store';

describe('cite render functions', () => {
  describe('renderCitation', () => {
    it('formats citation without heading correctly', () => {
      const citation: Citation = {
        chunkId: 'doc-01#0000',
        docId: 'doc-01',
        heading: '',
        start: 0,
        end: 50,
        quote: 'Test quote',
      };
      expect(renderCitation(citation)).toBe('[doc-01#0000] doc-01 · символи 0–50');
    });

    it('formats citation with heading correctly', () => {
      const citation: Citation = {
        chunkId: 'doc-02#0001',
        docId: 'doc-02',
        heading: 'Introduction',
        start: 10,
        end: 100,
        quote: 'Another test quote',
      };
      expect(renderCitation(citation)).toBe('[doc-02#0001] doc-02 › Introduction · символи 10–100');
    });
  });

  describe('renderContext', () => {
    it('includes every chunk id it receives', () => {
      const chunks: IndexedChunk[] = [
        {
          id: 'doc-01#0000',
          docId: 'doc-01',
          heading: '',
          start: 0,
          end: 30,
          text: 'First chunk text content.',
          vector: [0.1, 0.2],
        },
        {
          id: 'doc-02#0003',
          docId: 'doc-02',
          heading: 'Advanced Usage',
          start: 31,
          end: 70,
          text: 'Second chunk text content.',
          vector: [0.3, 0.4],
        },
      ];

      const context = renderContext(chunks);

      for (const chunk of chunks) {
        expect(context).toContain(`[${chunk.id}]`);
        expect(context).toContain(chunk.text);
        expect(context).toContain(chunk.docId);
      }
      expect(context).toContain('Advanced Usage');
    });
  });
});
