export const catalogPath = 'weave-catalog.json';
export const defaultRepository = 'chatsi-svg/Weave';
export const distributionBranch = 'distribution';
export const presetPath = (id, version) => `presets/${id}/v${version}.json`;
export const lorebookPath = (id, version) => `lorebooks/${id}/v${version}.json`;
export const quickReplyPath = (id, version) => `quick-replies/${id}/v${version}.json`;
export const catalogKinds = ['presets', 'lorebooks', 'quickReplies'];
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
    return { ...value, lorebooks: value.lorebooks ?? [], quickReplies: value.quickReplies ?? [] };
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
