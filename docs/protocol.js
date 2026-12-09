export const catalogPath = 'weave-catalog.json';
export const defaultRepository = 'chatsi-svg/Weave';
export const distributionBranch = 'distribution';
export const presetPath = (id, version) => `presets/${id}/v${version}.json`;
export const lorebookPath = (id, version) => `lorebooks/${id}/v${version}.json`;
export const quickReplyPath = (id, version) => `quick-replies/${id}/v${version}.json`;
export const promptPatchPath = (id, version) => `prompt-patches/${id}/v${version}.json`;
export const catalogKinds = ['presets', 'lorebooks', 'quickReplies', 'promptPatches'];
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const maximumBytes = 2 * 1024 * 1024;

export function readCatalog(value) {
    if (value?.schema !== 1 || !Array.isArray(value.presets) ||
        catalogKinds.some(kind => value[kind] !== undefined && !Array.isArray(value[kind]))) {
        throw Error('위브세트 목록 형식이 올바르지 않아요.');
    }
    const ids = new Set();
    for (const preset of catalogKinds.flatMap(kind => value[kind] ?? [])) {
        if (!idPattern.test(preset?.id) || ids.has(preset.id) || typeof preset.title !== 'string' ||
            !preset.title.trim() || !Number.isSafeInteger(preset.version) || preset.version < 1 ||
            (preset.deleted !== undefined && typeof preset.deleted !== 'boolean')) {
            throw Error('위브세트 목록에 잘못된 항목이 있어요.');
        }
        ids.add(preset.id);
    }
    return { ...value, lorebooks: value.lorebooks ?? [], quickReplies: value.quickReplies ?? [], promptPatches: value.promptPatches ?? [] };
}

export function promptLayout(preset) {
    readPreset(preset);
    const rows = preset.prompt_order.filter(row => Number(row?.character_id) === 100001);
    const order = rows.length === 1 ? rows[0].order : preset.prompt_order.length === 1 ? preset.prompt_order[0]?.order : null;
    if (!Array.isArray(order) || order.some(row => typeof row?.identifier !== 'string') ||
        new Set(order.map(row => row.identifier)).size !== order.length ||
        preset.prompts.some(row => typeof row?.identifier !== 'string') ||
        new Set(preset.prompts.map(row => row.identifier)).size !== preset.prompts.length) {
        throw Error('이 프리셋에서 적용할 프롬프트 순서를 하나로 확인하지 못했어요.');
    }
    return order;
}

export function readPromptPatch(value) {
    const roles = ['system', 'user', 'assistant'];
    const operations = value?.operations;
    if (value?.format !== 'weave-prompt-patch' || value.version !== 1 || !Array.isArray(operations) ||
        !operations.length || operations.length > 200 || operations.some(item =>
            !item || !['add', 'replace'].includes(item.action) || typeof item.id !== 'string' || !item.id ||
            typeof item.title !== 'string' || !item.title.trim() || typeof item.content !== 'string' ||
            !roles.includes(item.role) || (item.action === 'add' &&
                (!idPattern.test(item.id) || (item.after !== null && (typeof item.after !== 'string' || !item.after)))))) {
        throw Error('위브 프롬프트 수정묶음 형식을 확인해 주세요.');
    }
    if (new Set(operations.map(item => item.id)).size !== operations.length) throw Error('묶음에 중복된 프롬프트가 있어요.');
    return value;
}

export function applyPromptPatch(preset, bundle, positions = new Map()) {
    const result = structuredClone(preset);
    const order = promptLayout(result);
    const prompts = new Map(result.prompts.map(row => [row.identifier, row]));
    const tails = new Map();
    const notes = [];
    for (const item of readPromptPatch(bundle).operations) {
        const current = prompts.get(item.id);
        if (item.action === 'replace') {
            if (!current || current.marker) throw Error(`“${item.title}”을(를) 수정할 기존 프롬프트를 찾지 못했어요.`);
            notes.push(`수정 · ${current.name} — 기존 위치에서 교체`);
            Object.assign(current, { name: item.title, role: item.role, content: item.content });
            continue;
        }
        if (current || order.some(row => row.identifier === item.id)) throw Error(`“${item.title}”은(는) 이미 추가됐어요.`);
        const after = positions.has(item.id) ? positions.get(item.id) : item.after;
        const index = after === null ? order.length - 1 : order.findIndex(row => row.identifier === (tails.get(after) ?? after));
        if (after !== null && index < 0) throw Error(`“${item.title}”을(를) 넣을 위치를 선택해 주세요.`);
        const prompt = { identifier: item.id, name: item.title, role: item.role, content: item.content, system_prompt: false, marker: false };
        result.prompts.push(prompt);
        prompts.set(item.id, prompt);
        order.splice(index + 1, 0, { identifier: item.id, enabled: false });
        tails.set(after, item.id);
        notes.push(`추가 · ${item.title} — ${after === null ? '맨 끝' : (prompts.get(after)?.name ?? after) + ' 뒤'}에 꺼진 상태로 추가`);
    }
    return { preset: result, notes };
}

export function readQuickReply(value) {
    if (value?.version !== 2 || typeof value.name !== 'string' || !Array.isArray(value.qrList) ||
        value.qrList.some(reply => !reply || typeof reply.label !== 'string' || typeof reply.message !== 'string')) {
        throw Error('실리태번에서 내보낸 빠른 응답 세트 JSON을 선택해 주세요.');
    }
    return value;
}

export function readLorebook(value) {
    const entries = value?.entries;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries) ||
        Object.values(entries).some(entry => !entry || typeof entry !== 'object' || typeof entry.content !== 'string')) {
        throw Error('실리태번에서 내보낸 로어북 JSON을 선택해 주세요.');
    }
    return value;
}

export function readPreset(value) {
    if (!value || !Array.isArray(value.prompts) || !Array.isArray(value.prompt_order)) {
        throw Error('실리태번에서 내보낸 Chat Completion 프리셋 JSON을 선택해 주세요.');
    }
    return value;
}

export async function responseJson(response) {
    if (!response.ok) throw Error(`파일을 읽지 못했어요 (HTTP ${response.status}).`);
    return response.json();
}
