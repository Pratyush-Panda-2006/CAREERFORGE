// A word with its leading space, a number group, one punctuation mark, or a run of whitespace.
const PIECE = / ?\p{L}[\p{L}\p{M}']*| ?\p{N}{1,3}| ?[^\s\p{L}\p{M}\p{N}]|\s+/gu;
// Scripts written without spaces tend to cost about one token per character.
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

const SAMPLE_PRESETS = {
  uplink: 'Telemetry check: apogee burn complete, altitude 35786 km.',
  burn: 'ORBITER-X BURN PLAN // Stage-2 ignition T+00:14:22, delta-v 2410 m/s, inclination 28.5 deg, RCS nominal.',
  anomaly: 'CAUTION: Star tracker B thermal drift +1.8 C above baseline; switching attitude reference to IMU-2.'
};

export class AerospaceOrbiterTokenAnalyzer {
  // A BPE-like approximation: long words are split into chunks of about four letters.
  tokenize(text) {
    const tokens = [];
    for (const [piece] of String(text).matchAll(PIECE)) {
      if (!/\p{L}/u.test(piece)) {
        tokens.push(piece);
        continue;
      }
      const chars = [...piece];
      const lead = chars[0] === ' ' ? 1 : 0;
      const size = DENSE.test(piece) ? 1 : chars.length - lead <= 7 ? chars.length : 4;
      for (let start = 0; start < chars.length;) {
        // The leading space stays attached to the first chunk.
        const end = start + size + (start === 0 ? lead : 0);
        tokens.push(chars.slice(start, end).join(''));
        start = end;
      }
    }
    return tokens;
  }

  estimateTokens(text) {
    return this.tokenize(text).length;
  }

  getWordCount(text) {
    const words = String(text).match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu);
    return words ? words.length : 0;
  }

  // Counts code points, so an emoji is one character rather than two.
  getCharacterCount(text) {
    return [...String(text)].length;
  }

  calculateByteSize(text) {
    return new TextEncoder().encode(String(text)).length;
  }

  getCharacterFrequency(text, limit = 8) {
    const counts = new Map();
    for (const char of String(text).toLowerCase()) {
      if (!/\s/.test(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit);
  }

  getTokenDensity(text) {
    const tokens = this.estimateTokens(text);
    const words = this.getWordCount(text);
    const characters = this.getCharacterCount(text);
    const bytes = this.calculateByteSize(text);
    return {
      tokens,
      words,
      characters,
      bytes,
      charsPerToken: tokens > 0 ? Number((characters / tokens).toFixed(2)) : 0,
      tokensPerWord: words > 0 ? Number((tokens / words).toFixed(2)) : 0,
      bytesPerToken: tokens > 0 ? Number((bytes / tokens).toFixed(2)) : 0
    };
  }
}

if (typeof document !== 'undefined') {
  const analyzer = new AerospaceOrbiterTokenAnalyzer();
  const $ = (id) => document.getElementById(id);
  const PILL_LIMIT = 600;

  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const render = () => {
    const text = $('text').value;
    const tokens = analyzer.tokenize(text);
    const density = analyzer.getTokenDensity(text);
    const budget = Number($('budget').value);

    $('tokens').textContent = density.tokens;
    $('words').textContent = density.words;
    $('characters').textContent = density.characters;
    $('bytes').textContent = density.bytes;
    $('chars-per-token').textContent = density.charsPerToken.toFixed(2);
    $('tokens-per-word').textContent = density.tokensPerWord.toFixed(2);
    $('bytes-per-token').textContent = density.bytesPerToken.toFixed(2);

    const used = budget > 0 ? density.tokens / budget : 0;
    const level = used > 1 ? 'over' : used > 0.8 ? 'near' : 'ok';
    $('tokens').closest('div').dataset.level = level;
    $('budget-bar').dataset.level = level;
    $('budget-bar').style.width = `${Math.min(used * 100, 100).toFixed(1)}%`;
    $('budget-pct').textContent = budget > 0 ? `${Math.round(used * 100)}% of budget` : 'No budget';

    const warning = $('warning');
    warning.dataset.level = level;
    warning.textContent = used > 1 ? 'Over the token budget.' : used > 0.8 ? 'Close to the token budget.' : '';

    const pills = tokens.slice(0, PILL_LIMIT).map((token) => element('span', token.replace(/\n/g, '↵')));
    if (tokens.length > PILL_LIMIT) pills.push(element('em', `and ${tokens.length - PILL_LIMIT} more`));
    $('pills').replaceChildren(...pills);

    const freq = analyzer.getCharacterFrequency(text);
    const maxCount = freq.length > 0 ? freq[0][1] : 1;
    $('frequency').replaceChildren(
      ...freq.map(([char, count]) => {
        const item = document.createElement('li');
        const bar = element('span', '', 'freq-bar');
        bar.style.width = `${Math.round((count / maxCount) * 100)}%`;
        item.append(
          bar,
          element('span', char, 'freq-char'),
          element('span', `× ${count}`, 'freq-count')
        );
        return item;
      })
    );
  };

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sample = SAMPLE_PRESETS[btn.dataset.preset];
      if (sample !== undefined) {
        $('text').value = sample;
        render();
      }
    });
  });

  $('clear-btn')?.addEventListener('click', () => {
    $('text').value = '';
    render();
    $('text').focus();
  });

  $('text').addEventListener('input', render);
  $('budget').addEventListener('input', render);
  render();
}
