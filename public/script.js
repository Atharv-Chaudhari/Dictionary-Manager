// ===== DICTIONARY MANAGER =====
class DictionaryManager {
    constructor() {
        this.words = [];
        this.currentFilter = 'all';
        this.autoSync = true;
        this.syncInterval = null;
        this.isSyncing = false;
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
            for (const [id, pending] of this.pendingOperations) {
                if (this.isOperationApplied(pending.operation, data.words)) {
                    this.pendingOperations.delete(id);
                }
            }

            this.words = this.applyPendingOperations(data.words);
            this.updateStats();
            this.renderWordList();
            this.lastSyncTime = new Date();
            this.updateSyncStatusFromState();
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

    isOperationApplied(operation, words) {
        if (operation.operation === 'delete') {
            return !words.some(word => String(word.id) === String(operation.wordId));
        }

        const remoteWord = words.find(word => String(word.id) === String(operation.word.id));
        return Boolean(remoteWord
            && remoteWord.word === operation.word.word
            && remoteWord.definition === operation.word.definition
            && remoteWord.updatedAt === operation.word.updatedAt);
    }

    applyPendingOperations(words) {
        let mergedWords = [...words];
        for (const { operation } of this.pendingOperations.values()) {
            if (operation.operation === 'delete') {
                mergedWords = mergedWords.filter(word => String(word.id) !== String(operation.wordId));
            } else {
                mergedWords = mergedWords.filter(word => String(word.id) !== String(operation.word.id));
                mergedWords.push(operation.word);
            }
        }
        return mergedWords;
    }

    updateSyncStatusFromState() {
        const timedOutOperation = Array.from(this.pendingOperations.values()).find(pending => pending.errorMessage);
        if (timedOutOperation) {
            this.updateSyncStatus('error', timedOutOperation.errorMessage);
        } else if (this.pendingOperations.size > 0) {
            this.updateSyncStatus('queued', 'GitHub Actions is processing the save.');
        } else {
            this.updateSyncStatus('synced');
        }
    }

    async confirmPendingOperation(id) {
        for (let attempt = 0; attempt < 18 && this.pendingOperations.has(id); attempt++) {
            await new Promise(resolve => setTimeout(resolve, 5000));
            await this.syncFromRemote();
        }

        const pending = this.pendingOperations.get(id);
        if (pending) {
            pending.errorMessage = 'GitHub did not confirm this commit. Check the GitHub Actions run and retry if needed.';
            this.updateSyncStatus('error', pending.errorMessage);
            this.showToast(pending.errorMessage, 'error');
        } else {
            this.showToast('Changes synced with GitHub.', 'success');
        }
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

    async saveRemoteOperation(operation, nextWords, successMessage) {
        if (this.isSyncing) return false;

        this.isSyncing = true;
        this.updateSyncStatus('syncing');
        try {
            await this.pushToGitHub(operation);
            const pendingId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            this.pendingOperations.set(pendingId, { operation, errorMessage: '' });
            this.words = nextWords;
            this.updateStats();
            this.renderWordList();
            this.updateSyncStatusFromState();
            this.showToast(successMessage, 'info');
            this.confirmPendingOperation(pendingId);
            return true;
        } catch (error) {
            console.error('Remote save failed:', error);
            this.updateSyncStatus('error', error.message);
            this.showToast(error.message, 'error');
            return false;
        } finally {
            this.isSyncing = false;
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
            const wordData = await this.analyzeWithDictionaryAPI(word);
            
            if (wordData) {
                this.showAIResult(wordData);
            } else {
                throw new Error('Could not analyze word');
            }
            
        } catch (error) {
            console.error('Analysis failed:', error);
            resultDiv.replaceChildren();
            const message = document.createElement('p');
            message.textContent = `No definition found for "${word}" in the available dictionaries.`;
            resultDiv.appendChild(message);

            const addButton = document.createElement('button');
            addButton.className = 'btn btn-primary';
            addButton.style.marginTop = '15px';
            addButton.innerHTML = '<i class="fas fa-plus"></i> Add Manually';
            addButton.addEventListener('click', () => this.showAddWordModal(word));
            resultDiv.appendChild(addButton);
        }
    }
    
    async analyzeWithDictionaryAPI(word) {
        try {
            const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
            
            if (response.ok) {
                const data = await response.json();
                const firstResult = data[0];
                
                return {
                    word: word,
                    definition: firstResult.meanings[0]?.definitions[0]?.definition || 'No definition available',
                    partOfSpeech: firstResult.meanings[0]?.partOfSpeech || 'unknown',
                    pronunciation: firstResult.phonetic || '/.../',
                    examples: firstResult.meanings[0]?.definitions?.slice(0, 3).map(d => d.example).filter(Boolean) || [],
                    synonyms: firstResult.meanings[0]?.definitions[0]?.synonyms?.slice(0, 3) || [],
                    antonyms: [],
                    difficulty: 'medium',
                    source: 'Dictionary API'
                };
            }
            
        } catch (error) {
            console.log('Dictionary API failed:', error);
        }

        try {
            const response = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
            if (!response.ok) return null;

            const data = await response.json();
            const entry = Object.entries(data).find(([, definitions]) => Array.isArray(definitions) && definitions.length);
            if (!entry) return null;

            const [partOfSpeech, definitions] = entry;
            const definition = definitions[0];
            return {
                word,
                definition: definition.definition || 'No definition available',
                partOfSpeech,
                pronunciation: definition.sound?.[0]?.ipa || '',
                examples: definition.examples?.slice(0, 3).map(example => typeof example === 'string' ? example : example.text).filter(Boolean) || [],
                synonyms: [],
                antonyms: [],
                difficulty: 'medium',
                source: 'Wiktionary'
            };
        } catch (error) {
            console.log('Wiktionary lookup failed:', error);
            return null;
        }
    }
    
    showAIResult(wordData) {
        const resultDiv = document.getElementById('aiResult');
        const escape = (value) => this.escapeHtml(value);
        const difficulty = ['easy', 'medium', 'hard'].includes(wordData.difficulty)
            ? wordData.difficulty
            : 'medium';
        const examples = Array.isArray(wordData.examples) ? wordData.examples : [];
        const synonyms = Array.isArray(wordData.synonyms) ? wordData.synonyms : [];
        const antonyms = Array.isArray(wordData.antonyms) ? wordData.antonyms : [];
        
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
            
            <div class="ai-definition">${escape(wordData.definition)}</div>
            
            ${wordData.pronunciation ? `<p><strong>Pronunciation:</strong> ${escape(wordData.pronunciation)}</p>` : ''}
            
            ${examples.length > 0 ? `
            <div class="ai-examples">
                <h4><i class="fas fa-comment"></i> Examples</h4>
                <ul>
                    ${examples.map(ex => `<li>${escape(ex)}</li>`).join('')}
                </ul>
            </div>` : ''}
            
            ${synonyms.length > 0 || antonyms.length > 0 ? `
            <div class="ai-tags">
                ${synonyms.map(syn => `<span class="ai-tag synonym">${escape(syn)}</span>`).join('')}
                ${antonyms.map(ant => `<span class="ai-tag antonym">${escape(ant)}</span>`).join('')}
            </div>` : ''}
            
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
            const savedWord = await this.addWord(wordData);
            if (savedWord) {
                resultDiv.classList.remove('active');
                document.getElementById('aiWordInput').value = '';
            }
        });
    }
    
    // ===== WORD MANAGEMENT =====
    showAddWordModal(word = '', data = null) {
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
        const wordData = {
            word: document.getElementById('formWord').value.trim(),
            definition: document.getElementById('formDefinition').value.trim(),
            partOfSpeech: document.getElementById('formPartOfSpeech').value,
            difficulty: document.getElementById('formDifficulty').value,
            pronunciation: document.getElementById('formPronunciation').value.trim(),
            examples: document.getElementById('formExamples').value.split('\n').filter(e => e.trim()),
            synonyms: document.getElementById('formSynonyms').value.split(',').map(s => s.trim()).filter(s => s),
            antonyms: document.getElementById('formAntonyms').value.split(',').map(a => a.trim()).filter(a => a),
            source: 'Manual Entry'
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
            [...this.words, newWord],
            `"${newWord.word}" sent to GitHub Actions`
        );
        if (!saved) return null;
        return newWord;
    }
    
    async toggleMastered(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (word) {
            const updatedWord = {
                ...word,
                mastered: !word.mastered,
                updatedAt: new Date().toISOString()
            };
            const nextWords = this.words.map(item => item.id === wordId ? updatedWord : item);
            await this.saveRemoteOperation(
                { operation: 'upsert', word: updatedWord },
                nextWords,
                `"${word.word}" update sent to GitHub Actions`
            );
        }
    }
    
    async deleteWord(wordId) {
        const word = this.words.find(w => w.id === wordId);
        if (!word) return;
        
        if (confirm(`Delete "${word.word}" from your dictionary?`)) {
            const nextWords = this.words.filter(w => w.id !== wordId);
            const saved = await this.saveRemoteOperation(
                { operation: 'delete', wordId },
                nextWords,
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
        const examples = Array.isArray(word.examples) ? word.examples : [];
        const synonyms = Array.isArray(word.synonyms) ? word.synonyms : [];
        const antonyms = Array.isArray(word.antonyms) ? word.antonyms : [];
        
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
                        <h3>Definition</h3>
                        <div class="definition-content">${escape(word.definition)}</div>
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
                if (!word.word.toLowerCase().includes(searchLower) && 
                    !word.definition.toLowerCase().includes(searchLower)) {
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