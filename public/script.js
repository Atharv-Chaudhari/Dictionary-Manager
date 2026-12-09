// ===== DICTIONARY MANAGER =====
class DictionaryManager {
    constructor() {
        this.words = [];
        this.currentFilter = 'all';
        this.autoSync = true;
        this.syncInterval = null;
        this.isSyncing = false;
        this.activeSaves = 0;
        this.pendingConfirmationActive = false;
        this.lastSaveError = '';
        this.lastSyncTime = null;
        this.pendingOperations = new Map();
        
        this.syncConfig = {
            apiUrl: window.DICTIONARY_API_URL || '/api'
        };
        
        // Initialize the app
        this.init();
    }
    
    async init() {
        console.log('🚀 Initializing Dictionary Manager...');
        
        // Setup event listeners
        this.setupEventListeners();
        
        // Setup theme
        this.setupTheme();
        
        // Start auto-sync
        this.startAutoSync();
        await this.syncFromRemote();
    }
    
    // ===== EVENT LISTENERS =====
    setupEventListeners() {
        // Theme toggle
        document.getElementById('themeToggle').addEventListener('click', () => this.toggleTheme());
        
        // AI Analysis
        document.getElementById('aiAnalyzeBtn').addEventListener('click', () => this.analyzeWord());
        document.getElementById('aiWordInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.analyzeWord();
        });
        
        // Manual add buttons
        document.getElementById('manualAddBtn').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('addFirstWord').addEventListener('click', () => this.showAddWordModal());
        document.getElementById('startAI').addEventListener('click', () => {
            document.getElementById('aiWordInput').focus();
        });
        
        // Export
        document.getElementById('exportBtn').addEventListener('click', () => this.exportDictionary());
        
        // Search
        document.getElementById('searchInput').addEventListener('input', (e) => {
            this.renderWordList(e.target.value);
        });
        
        // Filters
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const filter = e.currentTarget.dataset.filter;
                this.setFilter(filter);
            });
        });
        
        // Modal close
        document.querySelectorAll('.modal-close').forEach(btn => {
            btn.addEventListener('click', function() {
                this.closest('.modal').classList.remove('active');
            });
        });
        
        // Close modal on backdrop click
        document.getElementById('wordModal').addEventListener('click', (e) => {
            if (e.target.id === 'wordModal') {
                e.target.classList.remove('active');
            }
        });
    }
    
    // ===== REMOTE SYNC =====
    async syncFromRemote() {
        if (this.isSyncing) return;
        
        this.isSyncing = true;
        this.updateSyncStatus('syncing');
        
        try {
            console.log('🔄 Syncing dictionary from Vercel...');

            const data = await this.fetchRemoteDictionary();
            let confirmedCount = 0;
            for (const [id, pending] of this.pendingOperations) {
                if (this.isOperationApplied(pending, data)) {
                    this.pendingOperations.delete(id);
                    confirmedCount++;
                }
            }

            this.words = this.applyPendingOperations(data.words);
            this.updateStats();
            this.renderWordList();
            this.lastSyncTime = new Date();
            this.updateSyncStatusFromState();
            if (confirmedCount > 0) {
                this.showToast(`${confirmedCount} change${confirmedCount === 1 ? '' : 's'} synced with GitHub.`, 'success');
            }
            console.log(`✅ Loaded ${data.words.length} words from Vercel`);
            
        } catch (error) {
            console.error('❌ Failed to sync dictionary:', error);
            this.updateSyncStatus('error', error.message);
        } finally {
            this.isSyncing = false;
        }
    }

    async fetchRemoteDictionary() {
        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/sync`, {
            cache: 'no-store',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `Dictionary load failed (${response.status})`);
        }

        const data = await response.json();
        if (!Array.isArray(data.words)) throw new Error('Remote dictionary has an invalid format');
        return data;
    }

    isOperationApplied(pending, data) {
        const operation = pending.operation;
        const processedIds = data.metadata?.processedRequestIds;
        if (Array.isArray(processedIds) && processedIds.includes(pending.requestId)) return true;

        const words = data.words;
        if (operation.operation === 'delete') {
            return !words.some(word => String(word.id) === String(operation.wordId)
                || (operation.wordText
                    && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
        }
        if (operation.operation === 'mastered') {
            const target = words.find(word => String(word.id) === String(operation.wordId)
                || (operation.wordText
                    && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
            return Boolean(target
                && target.mastered === operation.mastered
                && (!operation.updatedAt || target.updatedAt >= operation.updatedAt));
        }

        const targetKey = operation.word.word.trim().toLocaleLowerCase();
        const remoteWord = words.find(word => String(word.id) === String(operation.word.id)
            || word.word.trim().toLocaleLowerCase() === targetKey);
        if (!remoteWord) return false;

        const remoteSenseKeys = new Set(this.getWordSenses(remoteWord).map(sense =>
            `${sense.partOfSpeech.toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`
        ));
        const expectedSenses = this.getWordSenses(operation.word);
        return expectedSenses.every(sense =>
            remoteSenseKeys.has(`${sense.partOfSpeech.toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`)
        ) && (
            String(remoteWord.id) !== String(operation.word.id)
            || (remoteWord.mastered === operation.word.mastered
                && (!operation.word.updatedAt || remoteWord.updatedAt >= operation.word.updatedAt))
        );
    }

    applyPendingOperations(words) {
        let mergedWords = [...words];
        const pending = Array.from(this.pendingOperations.values())
            .sort((left, right) => left.enqueuedAt.localeCompare(right.enqueuedAt));
        for (const { operation } of pending) {
            if (operation.operation === 'delete') {
                mergedWords = mergedWords.filter(word => String(word.id) !== String(operation.wordId)
                    && !(operation.wordText
                        && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase()));
            } else if (operation.operation === 'mastered') {
                mergedWords = mergedWords.map(word => {
                    if (String(word.id) !== String(operation.wordId)
                        && !(operation.wordText
                            && word.word.trim().toLocaleLowerCase() === operation.wordText.trim().toLocaleLowerCase())) {
                        return word;
                    }
                    return { ...word, mastered: operation.mastered, updatedAt: operation.updatedAt };
                });
            } else {
                mergedWords = this.mergeWordEntries([...mergedWords, operation.word]);
            }
        }
        return this.mergeWordEntries(mergedWords);
    }

    getWordSenses(word) {
        const senses = Array.isArray(word.senses) && word.senses.length
            ? word.senses
            : [{
                definition: word.definition,
                partOfSpeech: word.partOfSpeech || 'unknown',
                examples: word.examples || [],
                synonyms: word.synonyms || [],
                antonyms: word.antonyms || [],
                sources: word.source ? [word.source] : [],
                sourceUrl: word.sourceUrl || ''
            }];
        return senses
            .filter(sense => sense && typeof sense.definition === 'string' && sense.definition.trim())
            .map(sense => ({
                ...sense,
                partOfSpeech: sense.partOfSpeech || word.partOfSpeech || 'unknown',
                examples: Array.isArray(sense.examples) ? sense.examples : [],
                synonyms: Array.isArray(sense.synonyms) ? sense.synonyms : [],
                antonyms: Array.isArray(sense.antonyms) ? sense.antonyms : [],
                sources: Array.isArray(sense.sources)
                    ? sense.sources
                    : (sense.source ? [sense.source] : [])
            }));
    }

    mergeWordEntries(words) {
        const merged = [];
        const positions = new Map();
        for (const word of words) {
            const key = word.word.trim().toLocaleLowerCase();
            const incoming = { ...word, senses: this.getWordSenses(word) };
            if (!positions.has(key)) {
                positions.set(key, merged.length);
                merged.push(incoming);
                continue;
            }

            const index = positions.get(key);
            const existing = merged[index];
            existing.senses = this.mergeSenseRecords([...existing.senses, ...incoming.senses]);
            existing.definition = existing.senses[0]?.definition || existing.definition;
            existing.partOfSpeech = existing.senses[0]?.partOfSpeech || existing.partOfSpeech;
            existing.examples = this.uniqueValues(existing.senses.flatMap(sense => sense.examples || []));
            existing.synonyms = this.uniqueValues(existing.senses.flatMap(sense => sense.synonyms || []));
            existing.antonyms = this.uniqueValues(existing.senses.flatMap(sense => sense.antonyms || []));
            existing.sources = this.uniqueValues(existing.senses.flatMap(sense => sense.sources || []));
            existing.mastered = String(existing.id) === String(incoming.id)
                ? incoming.mastered === true
                : existing.mastered === true || incoming.mastered === true;
            existing.baseForm = incoming.baseForm || existing.baseForm;
            existing.baseDefinition = incoming.baseDefinition || existing.baseDefinition;
            existing.pronunciation = existing.pronunciation || incoming.pronunciation;
        }
        return merged;
    }

    updateSyncStatusFromState() {
        const timedOutOperation = Array.from(this.pendingOperations.values()).find(pending => pending.errorMessage);
        if (this.activeSaves > 0) {
            this.updateSyncStatus('syncing');
        } else if (timedOutOperation) {
            this.updateSyncStatus('error', timedOutOperation.errorMessage);
        } else if (this.lastSaveError) {
            this.updateSyncStatus('error', this.lastSaveError);
        } else if (this.pendingOperations.size > 0) {
            this.updateSyncStatus('queued', 'Changes are saved in the GitHub queue.');
        } else {
            this.updateSyncStatus('synced');
        }
    }

    startPendingConfirmation() {
        if (this.pendingConfirmationActive) return;
        this.pendingConfirmationActive = true;

        const poll = async () => {
            try {
                while (this.pendingOperations.size > 0) {
                    await new Promise(resolve => setTimeout(resolve, 15000));
                    await this.syncFromRemote();
                    const now = Date.now();
                    for (const pending of this.pendingOperations.values()) {
                        if (!pending.errorMessage && now - pending.acceptedAt >= 7 * 60 * 1000) {
                            pending.errorMessage = 'This change is still saved in the GitHub queue, but has not been committed yet. The queue will retry automatically.';
                        }
                    }
                    this.updateSyncStatusFromState();
                }
            } finally {
                this.pendingConfirmationActive = false;
                if (this.pendingOperations.size > 0) this.startPendingConfirmation();
            }
        };
        poll();
    }
    
    mergeWithGitHubData(githubWords) {
        this.words = githubWords;
        this.updateStats();
        this.renderWordList();
    }
    
    async pushToGitHub(operation) {
        if (!this.syncConfig.apiUrl) throw new Error('Remote save endpoint is not configured');

        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/sync`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(operation)
        });

        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `Remote save failed (${response.status})`);
        }

        return response.json();
    }

    async saveRemoteOperation(operation, successMessage) {
        this.activeSaves++;
        this.lastSaveError = '';
        this.updateSyncStatus('syncing');
        try {
            const receipt = await this.pushToGitHub(operation);
            const pendingId = receipt.requestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            this.pendingOperations.set(pendingId, {
                requestId: pendingId,
                operation,
                enqueuedAt: receipt.enqueuedAt || new Date().toISOString(),
                acceptedAt: Date.now(),
                errorMessage: ''
            });
            this.words = this.applyPendingOperations(this.words);
            this.updateStats();
            this.renderWordList();
            this.updateSyncStatusFromState();
            this.showToast(
                receipt.workerNotified === false
                    ? `${successMessage}. It is saved in the durable queue; the scheduled worker will pick it up.`
                    : successMessage,
                'info'
            );
            this.startPendingConfirmation();
            return true;
        } catch (error) {
            console.error('Remote save failed:', error);
            this.lastSaveError = error.message;
            this.updateSyncStatus('error', error.message);
            this.showToast(error.message, 'error');
            return false;
        } finally {
            this.activeSaves--;
            this.updateSyncStatusFromState();
        }
    }
    
    // ===== AUTO-SYNC SYSTEM =====
    startAutoSync() {
        // Pull changes from GitHub every 60 seconds
        this.syncInterval = setInterval(() => {
            this.syncFromRemote();
        }, 60 * 1000);
        window.addEventListener('focus', () => this.syncFromRemote());
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.syncFromRemote();
        });
        
        console.log('🔁 Auto-pull started');
    }
    
    // ===== SYNC INDICATOR =====
    updateSyncStatus(status, detail = '') {
        const indicator = document.getElementById('syncStatus');
        if (!indicator) return;

        const syncedAt = this.lastSyncTime
            ? this.lastSyncTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
            : '';
        const statusConfig = {
            syncing: { icon: 'fa-sync-alt fa-spin', text: 'Checking sync...', color: 'var(--warning)' },
            synced: {
                icon: 'fa-check-circle',
                text: syncedAt ? `Synced with GitHub · ${syncedAt}` : 'Synced with GitHub',
                color: 'var(--success)'
            },
            queued: { icon: 'fa-clock', text: 'Commit queued', color: 'var(--warning)' },
            error: { icon: 'fa-exclamation-circle', text: 'Sync error', color: 'var(--danger)' }
        };
        
        const config = statusConfig[status] || statusConfig.synced;
        indicator.innerHTML = `<i class="fas ${config.icon}"></i> ${config.text}`;
        indicator.style.color = config.color;
        indicator.title = detail;
    }

    // ===== WORD ANALYSIS =====
    async analyzeWord() {
        const wordInput = document.getElementById('aiWordInput');
        const word = wordInput.value.trim();
        
        if (!word) {
            this.showToast('Please enter a word', 'error');
            return;
        }
        
        const resultDiv = document.getElementById('aiResult');
        resultDiv.innerHTML = '<div style="text-align: center; padding: 20px;"><i class="fas fa-spinner fa-spin"></i> Analyzing...</div>';
        resultDiv.classList.add('active');
        
        try {
            const wordData = await this.analyzeWithDictionaryAPI(word) || {
                word,
                definition: '',
                partOfSpeech: 'unknown',
                pronunciation: '',
                examples: [],
                synonyms: [],
                antonyms: [],
                difficulty: 'medium',
                source: 'AI-generated',
                senses: []
            };
            try {
                const enrichment = await this.enrichWithGemini(wordData);
                if (enrichment.enabled) wordData.ai = enrichment.result;
                else wordData.aiMessage = enrichment.reason;
            } catch (error) {
                console.error('AI enrichment failed:', error);
                wordData.aiError = error.message;
            }

            if (!wordData.senses.length && !wordData.ai) {
                const aiStatus = wordData.aiError || wordData.aiMessage;
                throw new Error(
                    `No definition was found in the available dictionary sources.${aiStatus ? ` ${aiStatus}` : ''}`
                );
            }
            if (!wordData.definition && wordData.ai) {
                wordData.definition = wordData.ai.explanation;
                wordData.partOfSpeech = wordData.ai.partOfSpeech || 'unknown';
            }
            this.showAIResult(wordData);
        } catch (error) {
            console.error('Analysis failed:', error);
            resultDiv.replaceChildren();
            const message = document.createElement('p');
            message.textContent = error.message;
            resultDiv.appendChild(message);

            const addButton = document.createElement('button');
            addButton.className = 'btn btn-primary';
            addButton.style.marginTop = '15px';
            addButton.innerHTML = '<i class="fas fa-plus"></i> Add Manually';
            addButton.addEventListener('click', () => this.showAddWordModal(word));
            resultDiv.appendChild(addButton);

            const searchLink = document.createElement('a');
            searchLink.className = 'btn btn-outline';
            searchLink.style.marginTop = '15px';
            searchLink.href = `https://www.google.com/search?q=${encodeURIComponent(`define ${word}`)}`;
            searchLink.target = '_blank';
            searchLink.rel = 'noopener noreferrer';
            searchLink.textContent = 'Search Google';
            resultDiv.appendChild(searchLink);
        }
    }
    
    async analyzeWithDictionaryAPI(word) {
        const [dictionaryData, wiktionarySenses] = await Promise.all([
            this.fetchDictionaryApiData(word),
            this.fetchWiktionarySenses(word)
        ]);
        const senses = this.mergeSenseRecords([...dictionaryData.senses, ...wiktionarySenses]).slice(0, 15);
        if (!senses.length) return null;

        const result = {
            word,
            definition: senses[0].definition,
            partOfSpeech: senses[0].partOfSpeech,
            pronunciation: dictionaryData.pronunciation || '',
            examples: this.uniqueValues(senses.flatMap(sense => sense.examples)).slice(0, 20),
            synonyms: this.uniqueValues(senses.flatMap(sense => sense.synonyms)).slice(0, 20),
            antonyms: this.uniqueValues(senses.flatMap(sense => sense.antonyms)).slice(0, 20),
            difficulty: 'medium',
            source: 'Dictionary sources',
            senses
        };

        for (const candidate of this.getBaseFormCandidates(word)) {
            const baseData = await this.fetchDictionaryApiData(candidate);
            if (baseData.senses.length) {
                result.baseForm = candidate;
                result.baseDefinition = baseData.senses[0].definition;
                break;
            }
        }
        return result;
    }

    uniqueValues(values) {
        const seen = new Set();
        return values.filter(value => {
            if (typeof value !== 'string' || !value.trim()) return false;
            const key = value.trim().toLocaleLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    mergeSenseRecords(senses) {
        const merged = [];
        const positions = new Map();
        for (const sense of senses) {
            const key = `${String(sense.partOfSpeech || 'unknown').toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`;
            if (!positions.has(key)) {
                positions.set(key, merged.length);
                merged.push({
                    ...sense,
                    examples: this.uniqueValues(sense.examples).slice(0, 20),
                    synonyms: this.uniqueValues(sense.synonyms).slice(0, 20),
                    antonyms: this.uniqueValues(sense.antonyms).slice(0, 20),
                    sources: this.uniqueValues(sense.sources).slice(0, 8)
                });
                continue;
            }

            const existing = merged[positions.get(key)];
            for (const field of ['examples', 'synonyms', 'antonyms', 'sources']) {
                const limit = field === 'sources' ? 8 : 20;
                existing[field] = this.uniqueValues([...existing[field], ...sense[field]]).slice(0, limit);
            }
            if (!existing.sourceUrl && sense.sourceUrl) existing.sourceUrl = sense.sourceUrl;
        }
        return merged;
    }

    async fetchDictionaryApiData(word) {
        try {
            const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
            if (!response.ok) return { senses: [], pronunciation: '' };
            const entries = await response.json();
            const senses = [];
            let pronunciation = '';
            for (const entry of entries) {
                pronunciation = pronunciation || entry.phonetic
                    || entry.phonetics?.find(phonetic => phonetic.text)?.text
                    || '';
                for (const meaning of entry.meanings || []) {
                    for (const definition of meaning.definitions || []) {
                        if (!definition.definition) continue;
                        senses.push({
                            definition: definition.definition,
                            partOfSpeech: meaning.partOfSpeech || 'unknown',
                            examples: definition.example ? [definition.example] : [],
                            synonyms: (definition.synonyms || []).slice(0, 20),
                            antonyms: (definition.antonyms || []).slice(0, 20),
                            sources: ['Free Dictionary'],
                            sourceUrl: 'https://dictionaryapi.dev/'
                        });
                    }
                }
            }
            return { senses: senses.slice(0, 12), pronunciation };
        } catch (error) {
            console.error('Free Dictionary lookup failed:', error);
            return { senses: [], pronunciation: '' };
        }
    }

    async fetchWiktionarySenses(word) {
        try {
            const response = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
            if (!response.ok) return [];
            const data = await response.json();
            const senses = [];
            for (const [partOfSpeech, definitions] of Object.entries(data)) {
                if (!Array.isArray(definitions)) continue;
                for (const definition of definitions) {
                    if (!definition.definition) continue;
                    senses.push({
                        definition: definition.definition,
                        partOfSpeech,
                        examples: (definition.examples || [])
                            .map(example => typeof example === 'string' ? example : example.text)
                            .filter(Boolean)
                            .slice(0, 20),
                        synonyms: [],
                        antonyms: [],
                        sources: ['Wiktionary'],
                        sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/\s+/g, '_'))}`
                    });
                }
            }
            return senses.slice(0, 12);
        } catch (error) {
            console.error('Wiktionary lookup failed:', error);
            return [];
        }
    }

    getBaseFormCandidates(word) {
        const normalized = word.toLocaleLowerCase();
        const candidates = [];
        const add = candidate => {
            if (candidate && candidate !== normalized && !candidates.includes(candidate)) candidates.push(candidate);
        };

        if (normalized.endsWith('ying') && normalized.length > 4) {
            add(normalized.slice(0, -3));
            add(`${normalized.slice(0, -4)}ie`);
        }
        if (normalized.endsWith('ing') && normalized.length > 4) {
            const stem = normalized.slice(0, -3);
            if (/([b-df-hj-np-tv-z])\1$/i.test(stem)) add(stem.slice(0, -1));
            add(`${stem}e`);
            add(stem);
        }
        if (normalized.endsWith('ied') && normalized.length > 4) {
            add(`${normalized.slice(0, -3)}y`);
        }
        if (normalized.endsWith('ed') && normalized.length > 3) {
            const stem = normalized.slice(0, -2);
            if (/([b-df-hj-np-tv-z])\1$/i.test(stem)) add(stem.slice(0, -1));
            add(stem);
            add(`${stem}e`);
        }
        if (normalized.endsWith('ies') && normalized.length > 4) add(`${normalized.slice(0, -3)}y`);
        if (normalized.endsWith('es') && normalized.length > 3) {
            add(normalized.slice(0, -2));
            add(normalized.slice(0, -1));
        }
        if (normalized.endsWith('s') && normalized.length > 2) add(normalized.slice(0, -1));
        return candidates.slice(0, 3);
    }

    async enrichWithGemini(wordData) {
        const response = await fetch(`${this.syncConfig.apiUrl.replace(/\/$/, '')}/enrich`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                word: wordData.word,
                senses: wordData.senses.slice(0, 8)
            })
        });
        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(result.error || `AI enrichment failed (${response.status})`);
        }
        return response.json();
    }
    
    showAIResult(wordData) {
        const resultDiv = document.getElementById('aiResult');
        const escape = (value) => this.escapeHtml(value);
        const difficulty = ['easy', 'medium', 'hard'].includes(wordData.difficulty)
            ? wordData.difficulty
            : 'medium';
        const senses = Array.isArray(wordData.senses) ? wordData.senses : [];
        const ai = wordData.ai || null;
        const baseForm = ai?.baseForm || wordData.baseForm;
        const baseDefinition = ai?.baseDefinition || wordData.baseDefinition;
        const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(`define ${wordData.word}`)}`;
        
        const html = `
            <div class="ai-word-header">
                <div>
                    <div class="ai-word-title">${escape(wordData.word)}</div>
                    <div class="ai-word-meta">
                        <span class="ai-tag">${escape(wordData.partOfSpeech)}</span>
                        <span class="ai-tag ${difficulty}">${difficulty}</span>
                    </div>
                </div>
                <button class="btn btn-sm" onclick="document.getElementById('aiResult').classList.remove('active')">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            
            ${wordData.pronunciation ? `<p><strong>Pronunciation:</strong> ${escape(wordData.pronunciation)}</p>` : ''}
            
            ${baseForm && baseForm.toLocaleLowerCase() !== wordData.word.toLocaleLowerCase() ? `
            <div class="ai-definition">
                <strong>${ai ? 'Base form' : 'Possible base form'}: ${escape(baseForm)}</strong>
                ${baseDefinition ? `<p>${escape(baseDefinition)}</p>` : ''}
            </div>` : ''}

            ${senses.length ? '<h4>Dictionary definitions</h4>' : '<p>No dictionary entry was found; this explanation is AI-generated.</p>'}
            ${senses.map((sense, index) => `
                <div class="ai-definition">
                    <strong>${escape(sense.partOfSpeech || 'Meaning')} · ${index + 1}</strong>
                    <p>${escape(sense.definition)}</p>
                    ${sense.examples?.length ? `<ul>${sense.examples.map(example => `<li>${escape(example)}</li>`).join('')}</ul>` : ''}
                    <small>Source: ${escape((sense.sources || []).join(', ') || 'Dictionary')}</small>
                    ${sense.sourceUrl ? `<a href="${escape(sense.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source</a>` : ''}
                </div>
            `).join('')}

            ${ai ? `
            <div class="ai-examples">
                <h4><i class="fas fa-robot"></i> Gemini explanation</h4>
                <p>${escape(ai.explanation)}</p>
                ${ai.examples?.length ? `<ul>${ai.examples.map(example => `<li>${escape(example)}</li>`).join('')}</ul>` : ''}
                <small>AI-generated; verify details against the dictionary sources.</small>
            </div>` : ''}

            ${wordData.aiMessage ? `<p>${escape(wordData.aiMessage)}</p>` : ''}
            ${wordData.aiError ? `<p role="alert">AI enrichment unavailable: ${escape(wordData.aiError)}</p>` : ''}
            
            <a class="btn btn-outline btn-sm" href="${escape(googleUrl)}" target="_blank" rel="noopener noreferrer">
                <i class="fas fa-search"></i> Search Google
            </a>
            
            <div style="display: flex; gap: 12px; margin-top: 24px;">
                <button class="btn btn-success" id="saveAIWord">
                    <i class="fas fa-save"></i> Save to Dictionary
                </button>
                <button class="btn btn-outline" id="editAIWord">
                    <i class="fas fa-edit"></i> Edit First
                </button>
            </div>
        `;
        
        resultDiv.innerHTML = html;
        document.getElementById('editAIWord').addEventListener('click', () => {
            this.showAddWordModal(wordData.word, wordData);
        });
        
        document.getElementById('saveAIWord').addEventListener('click', async () => {
            const wordToSave = { ...wordData };
            if (ai) {
                wordToSave.definition = wordData.definition || ai.explanation;
                wordToSave.partOfSpeech = wordData.partOfSpeech || ai.partOfSpeech || 'unknown';
                wordToSave.senses = [
                    ...senses,
                    {
                        definition: ai.explanation,
                        partOfSpeech: ai.partOfSpeech || wordData.partOfSpeech,
                        examples: ai.examples || [],
                        synonyms: [],
                        antonyms: [],
                        sources: ['Gemini AI (generated)'],
                        sourceUrl: ''
                    }
                ];
                wordToSave.baseForm = ai.baseForm || wordData.baseForm || '';
                wordToSave.baseDefinition = ai.baseDefinition || wordData.baseDefinition || '';
            }
            const savedWord = await this.addWord(wordToSave);
            if (savedWord) {
                resultDiv.classList.remove('active');
                document.getElementById('aiWordInput').value = '';
            }
        });
    }
    
    // ===== WORD MANAGEMENT =====
    showAddWordModal(word = '', data = null) {
        this.editingWordData = data;
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        const escape = (value) => this.escapeHtml(value);
        
        modalBody.innerHTML = `
            <form id="wordForm" style="display: grid; gap: 24px;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px;">
                    <div>
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-font"></i> Word *
                            </label>
                            <input type="text" id="formWord" value="${escape(word)}" required
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-book"></i> Definition *
                            </label>
                            <textarea id="formDefinition" rows="4" required 
                                      style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">${escape(data?.definition || '')}</textarea>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-comment"></i> Examples (one per line)
                            </label>
                            <textarea id="formExamples" rows="3"
                                      style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">${escape(data?.examples?.join('\n') || '')}</textarea>
                        </div>
                    </div>
                    
                    <div>
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-layer-group"></i> Part of Speech
                            </label>
                            <select id="formPartOfSpeech" 
                                    style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                                <option value="noun" ${(data?.partOfSpeech === 'noun' || !data) ? 'selected' : ''}>Noun</option>
                                <option value="verb" ${data?.partOfSpeech === 'verb' ? 'selected' : ''}>Verb</option>
                                <option value="adjective" ${data?.partOfSpeech === 'adjective' ? 'selected' : ''}>Adjective</option>
                                <option value="adverb" ${data?.partOfSpeech === 'adverb' ? 'selected' : ''}>Adverb</option>
                            </select>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-bolt"></i> Difficulty
                            </label>
                            <select id="formDifficulty" 
                                    style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                                <option value="easy" ${data?.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                                <option value="medium" ${(data?.difficulty === 'medium' || !data) ? 'selected' : ''}>Medium</option>
                                <option value="hard" ${data?.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
                            </select>
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-sync-alt"></i> Synonyms (comma separated)
                            </label>
                            <input type="text" id="formSynonyms" value="${escape(data?.synonyms?.join(', ') || '')}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-random"></i> Antonyms (comma separated)
                            </label>
                            <input type="text" id="formAntonyms" value="${escape(data?.antonyms?.join(', ') || '')}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                        
                        <div style="margin-bottom: 20px;">
                            <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--text-2);">
                                <i class="fas fa-volume-up"></i> Pronunciation
                            </label>
                            <input type="text" id="formPronunciation" value="${escape(data?.pronunciation || '')}"
                                   style="width: 100%; padding: 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--bg-2); color: var(--text-1);">
                        </div>
                    </div>
                </div>
                
                <div style="display: flex; gap: 12px; margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--border);">
                    <button type="button" class="btn" style="flex: 1;" onclick="document.getElementById('wordModal').classList.remove('active')">
                        Cancel
                    </button>
                    <button type="submit" class="btn btn-primary" style="flex: 1;">
                        <i class="fas fa-save"></i> Save Word
                    </button>
                </div>
            </form>
        `;
        
        const form = document.getElementById('wordForm');
        form.onsubmit = (e) => {
            e.preventDefault();
            this.saveWordFromForm();
        };
        
        modal.classList.add('active');
        document.getElementById('formWord').focus();
    }
    
    async saveWordFromForm() {
        const definition = document.getElementById('formDefinition').value.trim();
        const examples = document.getElementById('formExamples').value.split('\n').filter(e => e.trim()).slice(0, 20);
        const partOfSpeech = document.getElementById('formPartOfSpeech').value;
        const inheritedSenses = this.editingWordData?.senses || [];
        const ai = this.editingWordData?.ai;
        const wordData = {
            word: document.getElementById('formWord').value.trim(),
            definition,
            partOfSpeech,
            difficulty: document.getElementById('formDifficulty').value,
            pronunciation: document.getElementById('formPronunciation').value.trim(),
            examples,
            synonyms: document.getElementById('formSynonyms').value.split(',').map(s => s.trim()).filter(s => s).slice(0, 20),
            antonyms: document.getElementById('formAntonyms').value.split(',').map(a => a.trim()).filter(a => a).slice(0, 20),
            source: 'Manual Entry',
            senses: this.mergeSenseRecords([
                ...inheritedSenses,
                {
                    definition,
                    partOfSpeech,
                    examples,
                    synonyms: [],
                    antonyms: [],
                    sources: ['Manual Entry'],
                    sourceUrl: ''
                },
                ...(ai ? [{
                    definition: ai.explanation,
                    partOfSpeech: ai.partOfSpeech || partOfSpeech,
                    examples: ai.examples || [],
                    synonyms: [],
                    antonyms: [],
                    sources: ['Gemini AI (generated)'],
                    sourceUrl: ''
                }] : [])
            ]),
            baseForm: ai?.baseForm || this.editingWordData?.baseForm || '',
            baseDefinition: ai?.baseDefinition || this.editingWordData?.baseDefinition || ''
        };
        
        const savedWord = await this.addWord(wordData);
        if (savedWord) document.getElementById('wordModal').classList.remove('active');
    }
    
    async addWord(wordData) {
        const newWord = {
            id: Date.now() + Math.random(),
            ...wordData,
            mastered: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        
        const saved = await this.saveRemoteOperation(
            { operation: 'upsert', word: newWord },
            `"${newWord.word}" sent to GitHub Actions`
        );
        if (!saved) return null;
        return newWord;
    }
    
    async toggleMastered(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (word) {
            const operation = {
                operation: 'mastered',
                wordId,
                wordText: word.word,
                mastered: !word.mastered,
                updatedAt: new Date().toISOString()
            };
            await this.saveRemoteOperation(
                operation,
                `"${word.word}" update sent to GitHub Actions`
            );
        }
    }
    
    async deleteWord(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (!word) return;
        
        if (confirm(`Delete "${word.word}" from your dictionary?`)) {
            const saved = await this.saveRemoteOperation(
                { operation: 'delete', wordId, wordText: word.word },
                `Delete of "${word.word}" sent to GitHub Actions`
            );
            if (saved) document.getElementById('wordModal').classList.remove('active');
        }
    }
    
    viewWord(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (!word) return;
        const escape = (value) => this.escapeHtml(value);
        const difficulty = ['easy', 'medium', 'hard'].includes(word.difficulty) ? word.difficulty : 'medium';
        const senses = this.getWordSenses(word);
        const examples = this.uniqueValues(senses.flatMap(sense => sense.examples || []));
        const synonyms = this.uniqueValues(senses.flatMap(sense => sense.synonyms || []));
        const antonyms = this.uniqueValues(senses.flatMap(sense => sense.antonyms || []));
        
        const modal = document.getElementById('wordModal');
        const modalBody = document.getElementById('wordModalBody');
        
        modalBody.innerHTML = `
            <div class="word-detail">
                <div class="word-main">
                    <h1 class="word-title-large">${escape(word.word)}</h1>
                    
                    <div class="word-meta-grid">
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-layer-group"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Part of Speech</h4>
                                <p>${escape(word.partOfSpeech)}</p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-bolt"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Difficulty</h4>
                                <p><span class="word-badge ${difficulty}">${difficulty}</span></p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-star"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Status</h4>
                                <p><span class="word-badge ${word.mastered ? 'mastered' : ''}">${word.mastered ? 'Mastered' : 'Learning'}</span></p>
                            </div>
                        </div>
                        
                        <div class="meta-item">
                            <div class="meta-icon">
                                <i class="fas fa-calendar"></i>
                            </div>
                            <div class="meta-content">
                                <h4>Added</h4>
                                <p>${escape(new Date(word.createdAt).toLocaleDateString())}</p>
                            </div>
                        </div>
                    </div>
                    
                    <div class="definition-box">
                        <h3>Definitions &amp; Sources</h3>
                        ${senses.map((sense, index) => `
                            <div class="definition-content" style="margin-bottom: 16px;">
                                <strong>${escape(sense.partOfSpeech || 'Meaning')} · ${index + 1}</strong>
                                <p>${escape(sense.definition)}</p>
                                <small>${escape((sense.sources || []).join(', ') || 'Dictionary')}</small>
                                ${sense.sourceUrl ? `<a href="${escape(sense.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source</a>` : ''}
                            </div>
                        `).join('')}
                        ${word.baseForm && word.baseForm.toLocaleLowerCase() !== word.word.toLocaleLowerCase() ? `
                            <div class="ai-definition">
                                <strong>Possible base form: ${escape(word.baseForm)}</strong>
                                ${word.baseDefinition ? `<p>${escape(word.baseDefinition)}</p>` : ''}
                            </div>
                        ` : ''}
                    </div>
                </div>
                
                <div class="word-sidebar">
                    ${word.pronunciation ? `
                    <div>
                        <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                            <i class="fas fa-volume-up"></i> Pronunciation
                        </h3>
                        <p style="font-size: 18px; font-family: monospace;">${escape(word.pronunciation)}</p>
                    </div>
                    ` : ''}
                    
                    ${examples.length > 0 ? `
                    <div>
                        <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                            <i class="fas fa-comment"></i> Examples
                        </h3>
                        <div class="examples-list">
                            ${examples.map(ex => `<div class="example-item">${escape(ex)}</div>`).join('')}
                        </div>
                    </div>
                    ` : ''}
                    
                    ${synonyms.length > 0 || antonyms.length > 0 ? `
                    <div class="synonyms-antonyms">
                        ${synonyms.length > 0 ? `
                        <div>
                            <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                                <i class="fas fa-sync-alt"></i> Synonyms
                            </h3>
                            <div class="tags-container">
                                ${synonyms.map(syn => `<span class="ai-tag synonym">${escape(syn)}</span>`).join('')}
                            </div>
                        </div>
                        ` : ''}
                        
                        ${antonyms.length > 0 ? `
                        <div>
                            <h3 style="font-size: 16px; margin-bottom: 12px; color: var(--text-2);">
                                <i class="fas fa-random"></i> Antonyms
                            </h3>
                            <div class="tags-container">
                                ${antonyms.map(ant => `<span class="ai-tag antonym">${escape(ant)}</span>`).join('')}
                            </div>
                        </div>
                        ` : ''}
                    </div>
                    ` : ''}
                    
                    <div style="margin-top: auto;">
                        <div style="display: flex; gap: 12px;">
                            <button class="btn ${word.mastered ? 'btn-warning' : 'btn-success'}" id="toggleWordMastered" style="flex: 1;">
                                <i class="fas fa-star"></i> ${word.mastered ? 'Unmark Mastered' : 'Mark as Mastered'}
                            </button>
                            <button class="btn btn-danger" id="deleteViewedWord" style="flex: 1;">
                                <i class="fas fa-trash"></i> Delete
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('toggleWordMastered').addEventListener('click', () => this.toggleMastered(word.id));
        document.getElementById('deleteViewedWord').addEventListener('click', () => this.deleteWord(word.id));
        modal.classList.add('active');
    }
    
    // ===== UI RENDERING =====
    renderWordList(search = '') {
        const grid = document.getElementById('wordsGrid');
        const emptyState = document.getElementById('emptyState');
        
        let filteredWords = this.words.filter(word => {
            if (search) {
                const searchLower = search.toLowerCase();
                const searchableText = [
                    word.word,
                    ...this.getWordSenses(word).map(sense => sense.definition)
                ].join(' ').toLowerCase();
                if (!searchableText.includes(searchLower)) {
                    return false;
                }
            }
            
            switch(this.currentFilter) {
                case 'mastered': return word.mastered;
                case 'learning': return !word.mastered;
                case 'difficult': return word.difficulty === 'hard';
                case 'recent': 
                    const weekAgo = new Date();
                    weekAgo.setDate(weekAgo.getDate() - 7);
                    return new Date(word.createdAt) > weekAgo;
                default: return true;
            }
        });
        
        filteredWords.sort((a, b) => a.word.localeCompare(b.word));
        
        if (filteredWords.length === 0) {
            grid.innerHTML = '';
            emptyState.classList.add('active');
            return;
        }
        
        emptyState.classList.remove('active');
        
        grid.innerHTML = filteredWords.map(word => `
            <div class="word-card" data-word-id="${this.escapeHtml(word.id)}">
                <div class="word-header">
                    <h3 class="word-title">${this.escapeHtml(word.word)}</h3>
                    <span class="word-badge ${['easy', 'medium', 'hard'].includes(word.difficulty) ? word.difficulty : 'medium'}">${['easy', 'medium', 'hard'].includes(word.difficulty) ? word.difficulty : 'medium'}</span>
                </div>
                <p class="word-definition">${this.escapeHtml(word.definition)}</p>
                <div class="word-footer">
                    <div class="word-meta">
                        <span class="word-tag">${this.escapeHtml(word.partOfSpeech)}</span>
                        ${this.getWordSenses(word).length > 1 ? `<span class="word-tag">${this.getWordSenses(word).length} meanings</span>` : ''}
                        ${word.mastered ? '<span class="word-tag" style="background: rgba(59,130,246,0.1); color: var(--info);">Mastered</span>' : ''}
                    </div>
                    <div class="word-actions">
                        <button class="btn-icon" data-word-action="toggle" title="${word.mastered ? 'Unmark mastered' : 'Mark as mastered'}">
                            <i class="fas fa-star" style="${word.mastered ? 'color: var(--info);' : 'color: var(--text-3);'}"></i>
                        </button>
                        <button class="btn-icon" data-word-action="delete" title="Delete">
                            <i class="fas fa-trash" style="color: var(--danger);"></i>
                        </button>
                    </div>
                </div>
            </div>
        `).join('');
        grid.querySelectorAll('.word-card').forEach(card => {
            const word = this.words.find(item => String(item.id) === card.dataset.wordId);
            if (!word) return;

            card.addEventListener('click', (event) => {
                if (!event.target.closest('[data-word-action]')) this.viewWord(word.id);
            });
            card.querySelectorAll('[data-word-action]').forEach(button => {
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    if (button.dataset.wordAction === 'toggle') this.toggleMastered(word.id);
                    if (button.dataset.wordAction === 'delete') this.deleteWord(word.id);
                });
            });
        });
    }
    
    setFilter(filter) {
        this.currentFilter = filter;
        
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.filter === filter);
        });
        
        this.renderWordList(document.getElementById('searchInput').value);
    }
    
    updateStats() {
        document.getElementById('totalWords').textContent = this.words.length;
        
        const mastered = this.words.filter(w => w.mastered).length;
        document.getElementById('masteredWords').textContent = mastered;
        
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        const recent = this.words.filter(w => new Date(w.createdAt) > weekAgo).length;
        document.getElementById('recentWords').textContent = recent;
        
        const difficult = this.words.filter(w => w.difficulty === 'hard').length;
        document.getElementById('difficultWords').textContent = difficult;
    }
    
    exportDictionary() {
        const data = {
            words: this.words,
            metadata: {
                exportedAt: new Date().toISOString(),
                totalWords: this.words.length,
                version: '1.0'
            }
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dictionary_export_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        this.showToast('Dictionary exported successfully!', 'success');
    }
    
    // ===== THEME =====
    setupTheme() {
        document.body.classList.remove('dark-theme');
    }
    
    toggleTheme() {
        const isDark = document.body.classList.toggle('dark-theme');
        
        const icon = document.querySelector('#themeToggle i');
        if (icon) {
            icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
        }
        
        this.showToast(`Switched to ${isDark ? 'dark' : 'light'} theme`, 'info');
    }
    
    // ===== GITHUB SYNC CALLBACKS =====
    onDataUpdate(newData) {
        if (newData && newData.words) {
            console.log('🔄 Received updated data from GitHub');
            
            // Merge with local data
            this.mergeWithGitHubData(newData.words);
            
            // Update UI
            this.updateStats();
            this.renderWordList();
            
            this.showToast('🔄 Synced latest changes from other devices', 'success');
        }
    }
    
    // ===== UTILITIES =====
    escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer') || this.createToastContainer();
        const safeType = ['success', 'error', 'info'].includes(type) ? type : 'info';
        const icon = safeType === 'success' ? 'check-circle' : safeType === 'error' ? 'exclamation-circle' : 'info-circle';
        
        const toast = document.createElement('div');
        toast.className = `toast ${safeType}`;
        toast.innerHTML = `
            <i class="fas fa-${icon}"></i>
            <div></div>
        `;
        toast.lastElementChild.textContent = message;
        
        container.appendChild(toast);
        
        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
    
    createToastContainer() {
        const container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
        return container;
    }
}

// ===== INITIALIZE =====
window.dictionary = new DictionaryManager();