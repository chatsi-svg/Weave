export const catalogPath = 'weave-catalog.json';
export const defaultRepository = 'chatsi-svg/Weave';
export const distributionBranch = 'distribution';
export const presetPath = (id, version) => `presets/${id}/v${version}.json`;
export const lorebookPath = (id, version) => `lorebooks/${id}/v${version}.json`;
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const maximumBytes = 2 * 1024 * 1024;

export function readCatalog(value) {
    if (value?.schema !== 1 || !Array.isArray(value.presets) ||
        (value.lorebooks !== undefined && !Array.isArray(value.lorebooks))) {
        throw Error('위브세트 목록 형식이 올바르지 않아요.');
    }
    const ids = new Set();
    for (const preset of [...value.presets, ...(value.lorebooks ?? [])]) {
        if (!idPattern.test(preset?.id) || ids.has(preset.id) || typeof preset.title !== 'string' ||
            !preset.title.trim() || !Number.isSafeInteger(preset.version) || preset.version < 1 ||
            (preset.deleted !== undefined && typeof preset.deleted !== 'boolean')) {
            throw Error('위브세트 목록에 잘못된 항목이 있어요.');
        }
        ids.add(preset.id);
    }
    return { ...value, lorebooks: value.lorebooks ?? [] };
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
