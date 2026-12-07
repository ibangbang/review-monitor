import { describe, expect, it } from 'vitest';
import { heuristicAnalyzer } from '../src/analysis/heuristic';

describe('heuristic review analyzer', () => {
  it('flags crash reports as negative bugs', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      { rating: 1, title: '一打开就闪退', content: '根本用不了，点进去立刻崩溃。' },
    ]);
    expect(result?.sentiment).toBe('negative');
    expect(result?.topics).toContain('bugs');
  });

  it('recognises praise and UI topics', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      { rating: 5, title: '非常好用', content: '界面很漂亮，体验流畅，推荐给大家。' },
    ]);
    expect(result?.sentiment).toBe('positive');
    expect(result?.topics).toContain('ui');
  });

  it('keeps mild complaints neutral', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      { rating: 3, title: '还行', content: '功能没问题，就是广告有点多。' },
    ]);
    expect(result?.sentiment).toBe('neutral');
    expect(result?.topics).toContain('ads');
  });

  it('falls back to the rating when there is no text', async () => {
    const [positive, negative] = await heuristicAnalyzer.analyze([
      { rating: 5, title: null, content: null },
      { rating: 1, title: null, content: null },
    ]);
    expect(positive).toMatchObject({ sentiment: 'positive', topics: [] });
    expect(negative).toMatchObject({ sentiment: 'negative', topics: [] });
  });

  it('handles English text', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      { rating: 2, title: 'Crashes every time', content: 'It freezes on launch, useless.' },
    ]);
    expect(result?.sentiment).toBe('negative');
    expect(result?.topics).toContain('bugs');
  });

  it('mixes praise with a complaint into neutral sentiment and keeps the topic', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      { rating: 4, title: 'Great app', content: 'Love it, but too many ads.' },
    ]);
    expect(result?.sentiment).toBe('neutral');
    expect(result?.topics).toContain('ads');
  });

  it('caps topics at three and always reports the analyzer version', async () => {
    const [result] = await heuristicAnalyzer.analyze([
      {
        rating: 2,
        title: '太差了',
        content: '崩溃、卡顿、广告多、订阅贵、客服不回、界面丑。',
      },
    ]);
    expect(result?.topics.length).toBeLessThanOrEqual(3);
    expect(result?.sentiment).toBe('negative');
    expect(heuristicAnalyzer.version).toBe('heuristic-v1');
  });
});
