export class QuantumForgeVoiceCommander {
    constructor() {
        this.listening = false;
        this.routes = [
            { pattern: /^calibrate\s+(.+)$/i, action: 'CALIBRATE', reply: (m) => `Calibrating ${m[1]}.` },
            { pattern: /^cool\s+(.+)$/i, action: 'COOL_STAGE', reply: (m) => `Cooling ${m[1]} to 15mK.` },
            { pattern: /^(?:check\s+)?status$/i, action: 'STATUS', reply: () => 'All 128 qubits coherent.' },
            { pattern: /^abort(?:\s+run)?$/i, action: 'ABORT', reply: () => 'Emergency QPU halt engaged.' },
        ];
    }

    startListening(onTranscript = () => { }) {
        this.listening = !this.listening;
        const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
        if (this.listening && SR) {
            const rec = new SR();
            rec.onresult = (e) => onTranscript(e.results[0][0].transcript);
            rec.start();
        }
        return this.listening;
    }

    parseVoiceGrammar(transcript = '') {
        const clean = String(transcript).trim();
        for (const route of this.routes) {
            const match = clean.match(route.pattern);
            if (match) return { matched: true, action: route.action, target: match[1] || null, response: route.reply(match) };
        }
        return { matched: false, action: 'FALLBACK', target: null, response: `Unrecognized command: "${clean}"` };
    }

    synthesizeResponse(msg) {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.speak(new SpeechSynthesisUtterance(msg));
            return { spoken: true, message: msg };
        }
        return { spoken: false, message: msg };
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const cmd = new QuantumForgeVoiceCommander();
        const micBtn = document.getElementById('mic-btn');
        const status = document.getElementById('voice-status');
        const feed = document.getElementById('command-feed');
        const toast = document.getElementById('voice-toast');
        const runCommand = (text) => {
            const res = cmd.parseVoiceGrammar(text);
            cmd.synthesizeResponse(res.response);
            toast.textContent = res.response;
            feed.innerHTML = `<li><strong>[${res.action}]</strong> ${text} → ${res.response}</li>` + feed.innerHTML;
        };
        micBtn?.addEventListener('click', () => {
            const active = cmd.startListening(runCommand);
            status.textContent = active ? 'Listening...' : 'Standby';
            micBtn.classList.toggle('is-listening', active);
            if (active) runCommand('calibrate qubit array 4');
        });
    });
}