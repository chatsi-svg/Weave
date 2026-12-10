import { applyPromptPatch, catalogPath, defaultRepository, distributionBranch, lorebookPath, presetPath, promptLayout, promptPatchPath, quickReplyPath, readCatalog, readPreset, readPromptPatch, readQuickReply, responseJson } from './docs/protocol.js';
import { saveLorebook } from './lorebooks.js';
import { canRestartWeaveKit, updateWeaveKit } from './weave-kit-update.js';

const context = SillyTavern.getContext();
const settings = context.extensionSettings.weave ??= {};
const fold = name => name.normalize('NFKC').toLocaleLowerCase();

function availableName(title, names, fallback) {
    const cleaned = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '');
    const base = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? `위브 ${cleaned}` : cleaned || fallback;
    const used = new Set(names.map(fold));
    let name = base;
    for (let number = 2; used.has(fold(name)); number++) name = `${base} (${number})`;
    return name;
}

function start() {
    const panel = document.createElement('div');
    panel.className = 'weave-panel inline-drawer';
    panel.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header" role="button" tabindex="0" aria-expanded="false" aria-controls="weave-settings-content">
            <b><span aria-hidden="true">🧶</span> 위브</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down" aria-hidden="true"></div>
        </div>
        <div class="inline-drawer-content" id="weave-settings-content">
            <div class="weave-row">
                <button type="button" class="menu_button" data-load>목록 새로고침</button>
                <button type="button" class="menu_button" data-kit>위브키트 업데이트</button>
                <button type="button" class="menu_button" data-kit-restart hidden>위브키트 업데이트 + 실리 재시작</button>
            </div>
            <section class="weave-distribution" aria-label="공개 배포">
                <b>공개 배포</b>
                <div class="weave-row">
                    <label>프리셋 <select data-preset></select></label>
                    <button type="button" class="menu_button" data-new>새 프리셋으로 받기</button>
                </div>
                <small>포함된 정규식과 함께 새 프리셋 파일로 자동 저장돼요.</small>
                <div class="weave-row">
                    <label>로어북 <select data-lorebook></select></label>
                </div>
                <div class="weave-row">
                    <button type="button" class="menu_button" data-lorebook-save>로어북 받기</button>
                </div>
                <small>처음 가져오면 모든 채팅에 로어북이 자동으로 활성화돼요.</small>
                <div class="weave-row">
                    <label>빠른 응답 세트 <select data-quick-reply></select></label>
                    <button type="button" class="menu_button" data-quick-reply-save>새 세트로 받기</button>
                </div>
                <small>새 세트로 저장돼요. 빠른 응답에서 직접 선택해 사용하세요.</small>
                <div class="weave-row">
                    <label>프롬프트 수정묶음 <select data-prompt-patch></select></label>
                    <button type="button" class="menu_button" data-prompt-patch-open>적용 미리보기</button>
                </div>
            </section>
            <details>
                <summary>위브키트 서버 플러그인 첫 설정 · 서버 재시작</summary>
                <p>구형 플러그인을 쓰는 서버는 관리자가 실리태번 설치 폴더에서 아래 명령을 한 번 실행해 주세요.</p>
                <label>Windows PowerShell
                    <textarea class="text_pole" rows="2" readonly>npx.cmd -y https://github.com/chatsi-svg/-weave-kit/archive/cfdcbc3ceeadff449b01ae4b750429c6e9ce3ab5.tar.gz</textarea>
                </label>
                <label>Linux · macOS · Termux
                    <textarea class="text_pole" rows="2" readonly>npx -y https://github.com/chatsi-svg/-weave-kit/archive/cfdcbc3ceeadff449b01ae4b750429c6e9ce3ab5.tar.gz</textarea>
                </label>
                <p>설치 후 실리 서버를 재시작하세요. 이후에는 관리자가 위의 업데이트 버튼을 누르면 자동으로 내려받아요. 서버 플러그인의 새 버전을 받은 경우에만 서버를 재시작하면 돼요.</p>
                <p><a href="https://github.com/chatsi-svg/Weave#실리태번-서버-재시작" target="_blank" rel="noopener noreferrer">환경별 실리 서버 재시작 방법</a></p>
            </details>
            <p role="status"></p>
        </div>`;
    const header = panel.querySelector('.inline-drawer-header');
    header.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        header.click();
    });
    const presets = panel.querySelector('[data-preset]');
    const lorebooks = panel.querySelector('[data-lorebook]');
    const quickReplies = panel.querySelector('[data-quick-reply]');
    const promptPatches = panel.querySelector('[data-prompt-patch]');
    const status = panel.querySelector('[role=status]');
    const loadButton = panel.querySelector('[data-load]');
    const newButton = panel.querySelector('[data-new]');
    const lorebookButton = panel.querySelector('[data-lorebook-save]');
    const quickReplyButton = panel.querySelector('[data-quick-reply-save]');
    const patchButton = panel.querySelector('[data-prompt-patch-open]');
    const kitButton = panel.querySelector('[data-kit]');
    const kitRestartButton = panel.querySelector('[data-kit-restart]');
    const buttons = [loadButton, newButton, lorebookButton, quickReplyButton, patchButton, kitButton, kitRestartButton];
    let catalog;
    let catalogCommit;
    let busy = false;

    const manager = () => {
        const result = context.getPresetManager('openai');
        if (!result) throw Error('실리태번의 Chat Completion 프리셋 관리자를 열 수 없어요.');
        return result;
    };
    const populate = (select, label, entries) => select.replaceChildren(new Option(label, ''), ...entries
        .filter(entry => !entry.deleted)
        .map(entry => new Option(entry.title, entry.id)));
    populate(presets, '프리셋 선택', []);
    populate(lorebooks, '로어북 선택', []);
    populate(quickReplies, '빠른 응답 세트 선택', []);
    populate(promptPatches, '수정묶음 선택', []);
    async function run(action) {
        if (busy) return;
        busy = true;
        buttons.forEach(button => { button.disabled = true; });
        status.textContent = '처리 중…';
        try { status.textContent = await action(); }
        catch (error) { status.textContent = error.message; }
        finally {
            busy = false;
            buttons.forEach(button => { button.disabled = false; });
        }
    }
    async function read(path, commit = catalogCommit) {
        return responseJson(await fetch(`https://raw.githubusercontent.com/${defaultRepository}/${commit}/${path}`, {
            cache: 'no-store', signal: AbortSignal.timeout(15000),
        }));
    }
    async function load() {
        const refUrl = new URL(`https://api.github.com/repos/${defaultRepository}/git/ref/heads/${distributionBranch}`);
        refUrl.searchParams.set('_', String(Date.now()));
        const ref = await responseJson(await fetch(refUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) }));
        const commit = ref.object?.sha;
        if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('GitHub에서 최신 배포 버전을 확인하지 못했어요.');
        catalog = readCatalog(await read(catalogPath, commit));
        catalogCommit = commit;
        populate(presets, '프리셋 선택', catalog.presets);
        populate(lorebooks, '로어북 선택', catalog.lorebooks);
        populate(quickReplies, '빠른 응답 세트 선택', catalog.quickReplies);
        populate(promptPatches, '수정묶음 선택', catalog.promptPatches);
        return `프리셋 ${presets.options.length - 1}개 · 로어북 ${lorebooks.options.length - 1}개 · 빠른 응답 세트 ${quickReplies.options.length - 1}개 · 수정묶음 ${promptPatches.options.length - 1}개`;
    }
    async function savePreset() {
        const entry = catalog?.presets.find(item => !item.deleted && item.id === presets.value);
        if (!entry) throw Error('목록을 불러온 뒤 프리셋을 선택해 주세요.');
        const presetManager = manager();
        const preset = readPreset(await read(presetPath(entry.id, entry.version)));
        const name = availableName(entry.title, presetManager.getAllPresets(), '위브 프리셋');
        const previous = presetManager.getSelectedPreset();
        await presetManager.savePreset(name, preset);
        if (previous !== undefined && previous !== null) await presetManager.selectPreset(previous);
        return `“${name}” 버전 ${entry.version} 저장 완료.`;
    }
    jQuery(panel).on('inline-drawer-toggle', () => {
        const open = header.querySelector('.inline-drawer-icon').classList.contains('up');
        header.setAttribute('aria-expanded', String(open));
        if (open) {
            void canRestartWeaveKit().then(available => { kitRestartButton.hidden = !available; });
            if (!catalog) void run(load);
        }
    });
    loadButton.addEventListener('click', () => run(load));
    newButton.addEventListener('click', () => run(savePreset));
    lorebookButton.addEventListener('click', () => run(() => {
        const entry = catalog?.lorebooks.find(item => !item.deleted && item.id === lorebooks.value);
        if (!entry) throw Error('목록에서 로어북을 선택해 주세요.');
        return saveLorebook({ context, settings, entry, availableName, download: () => read(lorebookPath(entry.id, entry.version)) });
    }));
    quickReplyButton.addEventListener('click', () => run(async () => {
        const entry = catalog?.quickReplies.find(item => !item.deleted && item.id === quickReplies.value);
        if (!entry) throw Error('목록에서 빠른 응답 세트를 선택해 주세요.');
        const set = readQuickReply(await read(quickReplyPath(entry.id, entry.version)));
        const headers = context.getRequestHeaders();
        const readSettings = async () => responseJson(await fetch('/api/settings/get', {
            method: 'POST', headers, body: '{}', cache: 'no-store',
        }));
        const settings = await readSettings();
        if (!Array.isArray(settings.quickReplyPresets)) throw Error('실리태번의 빠른 응답 세트 목록을 읽지 못했어요.');
        const names = settings.quickReplyPresets.map(item => item?.name).filter(name => typeof name === 'string');
        const name = availableName(entry.title, names, '위브 빠른 응답');
        const data = { ...set, name };
        const input = document.querySelector('#qr--set-importFile');
        if (input && typeof DataTransfer === 'function') {
            const transfer = new DataTransfer();
            transfer.items.add(new File([JSON.stringify(data)], `${name}.json`, { type: 'application/json' }));
            input.files = transfer.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
            const deadline = Date.now() + 6000;
            while (input.files.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
            const saved = (await readSettings()).quickReplyPresets?.some(item => item?.name === name);
            if (!saved) throw Error('빠른 응답에서 세트 저장을 확인하지 못했어요. 빠른 응답 설정을 확인해 주세요.');
            return `“${name}” 세트를 저장했어요. 확장 → 빠른 응답에서 선택하세요.`;
        }
        const response = await fetch('/api/quick-replies/save', {
            method: 'POST', headers, body: JSON.stringify(data),
        });
        if (!response.ok) throw Error(`빠른 응답 세트를 저장하지 못했어요 (HTTP ${response.status}).`);
        return `“${name}” 세트를 저장했어요. 새로고침 후 빠른 응답에서 선택하세요.`;
    }));
    patchButton.addEventListener('click', () => run(async () => {
        const entry = catalog?.promptPatches.find(item => !item.deleted && item.id === promptPatches.value);
        if (!entry) throw Error('목록에서 프롬프트 수정묶음을 선택해 주세요.');
        const bundle = readPromptPatch(await read(promptPatchPath(entry.id, entry.version)));
        const presetManager = manager();
        const dialog = document.createElement('dialog');
        dialog.className = 'weave-patch-dialog';
        dialog.innerHTML = `<h3>어느 프리셋에 적용할까요?</h3>
            <label>Chat Completion 프리셋 <select data-target></select></label>
            <div data-positions></div>
            <ul data-changes></ul>
            <p data-message role="status"></p>
            <div class="weave-row">
                <button class="menu_button" type="button" data-apply disabled>이 프리셋에 적용</button>
                <button class="menu_button" type="button" data-cancel>취소</button>
            </div>`;
        const target = dialog.querySelector('[data-target]');
        const positions = dialog.querySelector('[data-positions]');
        const list = dialog.querySelector('[data-changes]');
        const message = dialog.querySelector('[data-message]');
        const apply = dialog.querySelector('[data-apply]');
        const cancel = dialog.querySelector('[data-cancel]');
        const choices = new Map();
        let preview;
        let baseline;
        function getTarget() {
            const { presets: data, preset_names: names } = presetManager.getPresetList();
            return Object.hasOwn(names, target.value) ? data[names[target.value]] : null;
        }
        function refresh() {
            apply.disabled = true;
            preview = null;
            list.replaceChildren();
            message.textContent = '';
            if (!target.value) return;
            try {
                const current = getTarget();
                baseline = JSON.stringify(current);
                preview = applyPromptPatch(current, bundle, choices);
                for (const note of preview.notes) {
                    const item = document.createElement('li');
                    item.textContent = note;
                    list.append(item);
                }
                apply.disabled = false;
            } catch (error) { message.textContent = error.message; }
        }
        target.replaceChildren(new Option('프리셋 선택', ''), ...presetManager.getAllPresets().map(name => new Option(name, name)));
        target.addEventListener('change', () => {
            choices.clear();
            positions.replaceChildren();
            if (target.value) {
                try {
                    const current = getTarget();
                    const order = promptLayout(current);
                    const names = new Map(current.prompts.map(prompt => [prompt.identifier, prompt.name]));
                    for (const item of bundle.operations.filter(item => item.action === 'add' &&
                        item.after !== null && !order.some(row => row.identifier === item.after))) {
                        const label = document.createElement('label');
                        label.textContent = `${item.title} 삽입 위치 `;
                        const select = document.createElement('select');
                        const options = order.map(row => new Option(`${names.get(row.identifier) ?? row.identifier} 뒤`, row.identifier));
                        select.replaceChildren(new Option('위치 선택', ''), new Option('맨 끝', 'weave:end'), ...options);
                        select.addEventListener('change', () => {
                            if (select.value) choices.set(item.id, select.value === 'weave:end' ? null : select.value);
                            else choices.delete(item.id);
                            refresh();
                        });
                        label.append(select);
                        positions.append(label);
                    }
                } catch {
                    // The preview below reports unsupported layouts.
                }
            }
            refresh();
        });
        let saving = false;
        let result = '수정묶음 적용을 취소했어요.';
        apply.addEventListener('click', async () => {
            if (saving || !preview) return;
            if (baseline !== JSON.stringify(getTarget())) {
                refresh();
                message.textContent = '프리셋이 바뀌었어요. 변경 안내를 다시 확인해 주세요.';
                return;
            }
            saving = true;
            apply.disabled = cancel.disabled = target.disabled = positions.inert = true;
            try {
                const previous = presetManager.getSelectedPreset();
                await presetManager.savePreset(target.value, preview.preset);
                if (previous !== undefined && previous !== null) await presetManager.selectPreset(previous);
                result = `“${target.value}” 프리셋에 수정묶음을 적용했어요.`;
                dialog.close();
            } catch (error) {
                message.textContent = error.message;
                apply.disabled = cancel.disabled = target.disabled = positions.inert = false;
            } finally { saving = false; }
        });
        cancel.addEventListener('click', () => dialog.close());
        dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
        document.body.append(dialog);
        return new Promise(resolve => {
            dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, { once: true });
            dialog.showModal();
        });
    }));
    kitButton.addEventListener('click', () => run(() => updateWeaveKit(context)));
    kitRestartButton.addEventListener('click', () => {
        if (!window.confirm('플러그인에 새 버전이 있으면 실리태번을 잠깐 재시작할까요?')) return;
        void run(() => updateWeaveKit(context, { restart: true, onStatus: message => { status.textContent = message; } }));
    });
    document.querySelector('#extensions_settings')?.append(panel);
}

jQuery(start);
