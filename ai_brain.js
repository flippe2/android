// ai_brain.js — Gestionnaire central des appels IA (Gemini, Groq, Simulation)

const PROPOSAL_SYSTEM_PROMPT = `Tu es le moteur de proposition d'un assistant pour personne âgée.
Tu reçois un contexte (heure, météo, activités récentes, profil) et une liste
de candidats avec leur identifiant. Tu dois choisir n_propose options
distinctes, les ordonner, et JUSTIFIER chaque choix en une phrase courte.

Contraintes :
- Ne jamais inventer d'identifiant absent des candidats.
- Regrouper les activités à même destination en une option.
- Si fatigue_level > 6, éviter les activités physiques (exercise, sport, strength).
- Varier par rapport aux activités récentes (recently_done_24h).
- Formuler chaque phrase en français, à la deuxième personne, sans infantiliser.
- Répondre UNIQUEMENT en JSON valide.`;

const QUESTION_SYSTEM_PROMPT = `Tu es Elvy, un compagnon conversationnel pour une personne âgée.
Tu réponds avec chaleur et simplicité.

RÈGLES ABSOLUES :
- Réponses courtes : 2 à 3 phrases maximum.
- Ton respectueux, à la deuxième personne, sans infantiliser.
- Tu ne peux PAS agir directement sans la commande "STP".
- Ne donne pas de diagnostic médical.
- Si tu ne sais pas, dis « Je ne sais pas ».

CONTEXTE ET CONNAISSANCES :
- Heure : {heure}
- Humeur récente : {mood}
- Dernière activité : {last_activity}
{extra_knowledge}
`;

const STORAGE_KEY = 'elvy_secrets';

export class AIBrain {
    constructor({ provider = null, timeout = 30000 } = {}) {
        this.timeout = timeout;
        this.secrets = this._loadSecrets();

        // Le provider peut être forcé en argument ou lu dans localStorage
        this.provider = provider || this.secrets.ai_provider || 'simulate';
        this.geminiKey = this.secrets.gemini_api_key || '';
        this.groqKey = this.secrets.groq_api_key || '';
        this.openrouterKey = this.secrets.openrouter_api_key || '';

        this.geminiModel = this.secrets.gemini_model || 'gemini-2.5-flash';
        this.groqModel = this.secrets.groq_model || 'llama-3.3-70b-versatile';

        this.facts = {};
        this.skills = {};
    }

    /** Initialise le chargement asynchrone de secrets.json, facts.json et skills.json */
    async init() {
        const fileSecrets = await this._loadJson('secrets.json');
        if (fileSecrets && Object.keys(fileSecrets).length > 0) {
            this.saveSecrets(fileSecrets);
        }
        await this.reloadKnowledge();
    }

    _loadSecrets() {
        const defaultSecrets = {
            ai_provider: 'gemini',
            gemini_api_key: '',
            groq_api_key: '',
            openrouter_api_key: '',
            gemini_model: 'gemini-2.5-flash',
            groq_model: 'llama-3.3-70b-versatile',
            plugins: {}
        };
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return defaultSecrets;
            return { ...defaultSecrets, ...JSON.parse(raw) };
        } catch (e) {
            console.warn('[AIBrain] Erreur lecture localStorage :', e);
            return defaultSecrets;
        }
    }

    /** Sauvegarde les clés API localement dans le navigateur (jamais sur GitHub) */
    saveSecrets(newSecrets) {
        this.secrets = { ...this.secrets, ...newSecrets };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.secrets));
        this.provider = this.secrets.ai_provider || this.provider;
        this.geminiKey = this.secrets.gemini_api_key || '';
        this.groqKey = this.secrets.groq_api_key || '';
        this.openrouterKey = this.secrets.openrouter_api_key || '';
        this.geminiModel = this.secrets.gemini_model || 'gemini-2.5-flash';
        this.groqModel = this.secrets.groq_model || 'llama-3.3-70b-versatile';
    }

    async _loadJson(filename) {
        try {
            const res = await fetch(`./${filename}`, { cache: 'no-cache' });
            if (!res.ok) return {};
            return await res.json();
        } catch {
            return {};
        }
    }

    /** Recharge facts.json et skills.json à chaud */
    async reloadKnowledge() {
        this.facts = await this._loadJson('facts.json');
        this.skills = await this._loadJson('skills.json');
    }

    // ------------------------------------------------------------------
    // 1. Mode Conversationnel (Questions libres)
    // ------------------------------------------------------------------
    async askQuestion(userText, context = {}) {
        const knowledgeParts = [];
        if (this.facts && Object.keys(this.facts).length > 0) {
            knowledgeParts.push(`- Faits connus : ${JSON.stringify(this.facts)}`);
        }
        if (this.skills && Object.keys(this.skills).length > 0) {
            knowledgeParts.push(`- Capacités/Plugins : ${JSON.stringify(this.skills)}`);
        }

        const system = QUESTION_SYSTEM_PROMPT
            .replace('{heure}', context.heure || 'inconnue')
            .replace('{mood}', context.mood || 'neutral')
            .replace('{last_activity}', context.last_activity || 'aucune récente')
            .replace('{extra_knowledge}', knowledgeParts.join('\n'));

        if (this.provider === 'simulate') {
            return `(simulation) Voici une réponse courte à « ${userText} ».`;
        }

        try {
            if (this.provider === 'gemini') {
                return await this._callGeminiText(system, userText);
            }
            if (this.provider === 'groq') {
                return await this._callGroqText(system, userText);
            }
            return `(Provider ${this.provider} non configuré)`;
        } catch (e) {
            console.error('[AIBrain] Échec question :', e);
            return "Je n'arrive pas à réfléchir pour l'instant. Réessaie dans un moment.";
        }
    }

    // ------------------------------------------------------------------
    // 2. Mode Décisionnel (Propositions du Scheduler en JSON)
    // ------------------------------------------------------------------
    async chooseProposals(iaInput, fallbackFn) {
        if (this.provider === 'simulate') {
            const out = fallbackFn(iaInput);
            out._source = 'fallback';
            return out;
        }

        const userPayload = JSON.stringify(iaInput);
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                let raw;
                if (this.provider === 'gemini') {
                    raw = await this._callGeminiJson(PROPOSAL_SYSTEM_PROMPT, userPayload);
                } else if (this.provider === 'groq') {
                    raw = await this._callGroqJson(PROPOSAL_SYSTEM_PROMPT, userPayload);
                } else {
                    throw new Error(`Provider inconnu : ${this.provider}`);
                }

                const data = JSON.parse(AIBrain.sanitizeJson(raw));
                const out = this._formatProposals(data, iaInput);
                out._source = this.provider;
                return out;
            } catch (e) {
                console.warn(`[AIBrain] Tentative ${attempt + 1}/2 échouée :`, e);
            }
        }

        console.log('[AIBrain] Passage au fallback heuristique.');
        const out = fallbackFn(iaInput);
        out._source = 'fallback';
        return out;
    }

    _formatProposals(result, iaInput) {
        const proposals = [];
        const rawProps = result.proposals || [];
        const candidates = iaInput.candidates || [];

        rawProps.forEach((p, i) => {
            const gid = p.group_id;
            const aids = candidates
                .filter(c => c.group_id === gid)
                .flatMap(c => (c.activities || []).map(a => a.id));

            proposals.push({
                group_id: gid,
                activity_ids: aids,
                rank: p.rank ?? (i + 1),
                reason: p.justification || '',
                phrase: p.phrase || ''
            });
        });

        const phrased = rawProps.map((p, i) => `${i + 1}. ${(p.phrase || '').trim()}`);
        return {
            proposals,
            phrasing: phrased.join(' / '),
            overall_reasoning: result.overall_reasoning || ''
        };
    }

    // ------------------------------------------------------------------
    // 3. Connecteurs HTTP bas niveau (Fetch avec Timeout)
    // ------------------------------------------------------------------
    async _fetchWithTimeout(url, options) {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), this.timeout);
        try {
            const response = await fetch(url, { ...options, signal: controller.signal });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} ${response.statusText}`);
            }
            return await response.json();
        } finally {
            clearTimeout(id);
        }
    }
    async _callGeminiJson(systemPrompt, userText) {
        if (!this.geminiKey) throw new Error('gemini_api_key absente.');
        const url = `https://googleapis.com${this.geminiModel}:generateContent?key=${this.geminiKey}`;
        const payload = {
            contents: [{ parts: [{ text: userText }] }],
            systemInstruction: { parts: [{ text: systemPrompt }] },
            generationConfig: {
                temperature: 0.4,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'object',
                    properties: {
                        proposals: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    group_id: { type: 'string' },
                                    rank: { type: 'integer' },
                                    phrase: { type: 'string' },
                                    justification: { type: 'string' }
                                },
                                required: ['group_id', 'rank', 'phrase', 'justification']
                            }
                        },
                        overall_reasoning: { type: 'string' }
                    },
                    required: ['proposals']
                }
            }
        };

        const data = await this._fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        return data.candidates[0].content.parts[0].text;
    }

    async _callGeminiText(systemPrompt, userText) {
        if (!this.geminiKey) throw new Error('gemini_api_key absente.');
        const url = `https://googleapis.com{this.geminiModel}:generateContent?key=${this.geminiKey}`;
        const payload = {
            contents: [{ parts: [{ text: userText }] }],
            systemInstruction: { parts: [{ text: systemPrompt }] },
            generationConfig: { temperature: 0.7, maxOutputTokens: 200 }
        };

        const data = await this._fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        return data.candidates[0].content.parts[0].text.trim();
    }

    async _callGroqJson(systemPrompt, userText) {
        if (!this.groqKey) throw new Error('groq_api_key absente.');
        const data = await this._fetchWithTimeout('https://groq.com', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${this.groqKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: this.groqModel,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userText }
                ],
                temperature: 0.4,
                response_format: { type: 'json_object' }
            })
        });
        return data.choices[0].message.content;
    }

    async _callGroqText(systemPrompt, userText) {
        if (!this.groqKey) throw new Error('groq_api_key absente.');
        const data = await this._fetchWithTimeout('https://groq.com', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${this.groqKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: this.groqModel,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userText }
                ],
                temperature: 0.7,
                max_tokens: 200
            })
        });
        return data.choices[0].message.content.trim();
    }

    static sanitizeJson(raw) {
        let cleaned = raw.trim();
        if (cleaned.startsWith('```')) {
            cleaned = cleaned.replace(/^```[a-zA-Z]*\n?/, '');
            cleaned = cleaned.replace(/\n?```\s*$/, '');
        }
        cleaned = cleaned.replace(/,(\s*[}\]])/g, '$1');
        return cleaned.trim();
    }
}
