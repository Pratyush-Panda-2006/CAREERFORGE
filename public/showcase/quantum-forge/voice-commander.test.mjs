import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeVoiceCommander } from './voice-commander.js';

describe('QuantumForgeVoiceCommander', () => {
    it('matches voice grammar regex and routes commands accurately', () => {
        const cmd = new QuantumForgeVoiceCommander();
        const res = cmd.parseVoiceGrammar('calibrate qubit 7');
        assert.equal(res.matched, true);
        assert.equal(res.action, 'CALIBRATE');
        assert.equal(res.target, 'qubit 7');
        assert.equal(cmd.parseVoiceGrammar('check status').action, 'STATUS');
    });

    it('handles unrecognized phrases with a fallback route', () => {
        const cmd = new QuantumForgeVoiceCommander();
        const fallback = cmd.parseVoiceGrammar('play jazz music');
        assert.equal(fallback.matched, false);
        assert.equal(fallback.action, 'FALLBACK');
        assert.ok(fallback.response.includes('Unrecognized command'));
    });
});