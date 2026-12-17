import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '..', 'index.js');
const src = fs.readFileSync(indexPath, 'utf8');

function sliceBetween(startMarker, endMarker) {
    const start = src.indexOf(startMarker);
    assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
    const end = src.indexOf(endMarker, start);
    assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
    return src.slice(start, end);
}

test('SO_CONN_MODES, soConnFor, soConn, soModeConnOptions & soConnSummaryOf routing behavior', () => {
    const connBlock = sliceBetween(
        "const SO_CONN_MODES = ['main'",
        'function soConnIssueText(mc)'
    );
    const optionsBlock = sliceBetween(
        'function soModeConnOptions(s, profiles)',
        'function soConnUsedBy(s, name)'
    );

    const sandbox = {
        ENABLE_MODE_CONN: true,
        resolveEndpointUrl: (s) => (s && s.endpoint ? s.endpoint + '/chat/completions' : ''),
        normalizeUrl: (ep, raw) => (raw ? ep : (ep ? ep + '/chat/completions' : '')),
        getSettings: () => sandbox._settings,
        getCtx: () => ({}),
        getProfiles: () => sandbox._profiles,
        _settings: {
            mode: 'direct',
            endpoint: 'https://main.example/v1',
            apiKey: 'k-main',
            model: 'main-model',
            connPresets: [
                { name: '强模型写作', endpoint: 'https://write.example/v1', apiKey: 'k-w', model: 'claude-sonnet-4' },
                { name: '复核模型', endpoint: 'https://audit.example/v1', apiKey: 'k-a', model: 'gemini-2.5-pro' },
            ],
            modeConnSel: {},
        },
        _profiles: [
            { id: 'prof-1', name: '酒馆预设A' },
            { id: 'prof-2', name: '酒馆预设B' },
        ],
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${connBlock}\n${optionsBlock}\nthis._exports = { SO_CONN_MODES, SO_CONN_COPY, soConnSelParse, soConnModeOf, soConnFor, soConn, soConnSummaryOf, soModeConnOptions };`,
        sandbox
    );
    const { SO_CONN_MODES, SO_CONN_COPY, soConnFor, soConn, soConnSummaryOf, soModeConnOptions } = sandbox._exports;

    assert.ok(SO_CONN_MODES.includes('outline'));
    assert.ok(SO_CONN_MODES.includes('outlineAudit'));
    assert.equal(SO_CONN_COPY.rows.outline, '大纲编写');
    assert.equal(SO_CONN_COPY.rows.outlineAudit, '大纲独立复核');
    assert.equal(SO_CONN_COPY.followOutline, '跟大纲编写一样');

    // 1. Both unset -> both resolve to main
    const mcOutlineDefault = soConn('outline', sandbox._settings);
    assert.equal(mcOutlineDefault.model, 'main-model');
    assert.equal(mcOutlineDefault.chosen, false);

    const mcAuditDefault = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditDefault.model, 'main-model');
    assert.equal(mcAuditDefault.modeId, 'outlineAudit');

    // 2. outline set to saved preset, outlineAudit unset -> outlineAudit inherits outline!
    sandbox._settings.modeConnSel = { outline: 'saved:强模型写作' };
    const mcOutlineSaved = soConn('outline', sandbox._settings);
    assert.equal(mcOutlineSaved.model, 'claude-sonnet-4');
    assert.equal(soConnSummaryOf(mcOutlineSaved, sandbox._profiles), '强模型写作 (claude-sonnet-4)');

    const mcAuditInherited = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditInherited.model, 'claude-sonnet-4');
    assert.equal(mcAuditInherited.modeId, 'outlineAudit');
    assert.equal(mcAuditInherited.label, '强模型写作');

    // 3. outline set to ST profile, outlineAudit unset -> soConn fetches profiles properly!
    sandbox._settings.modeConnSel = { outline: 'profile:prof-1' };
    const mcAuditInheritedProfile = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditInheritedProfile.kind, 'profile');
    assert.equal(mcAuditInheritedProfile.profileId, 'prof-1');
    assert.equal(mcAuditInheritedProfile.missing, false);
    assert.equal(soConnSummaryOf(mcAuditInheritedProfile, sandbox._profiles), '配置文件：酒馆预设A');

    // 4. outlineAudit explicitly overridden -> uses its own connection
    sandbox._settings.modeConnSel = { outline: 'saved:强模型写作', outlineAudit: 'saved:复核模型' };
    const mcAuditExplicit = soConn('outlineAudit', sandbox._settings);
    assert.equal(mcAuditExplicit.model, 'gemini-2.5-pro');
    assert.equal(soConnSummaryOf(mcAuditExplicit, sandbox._profiles), '复核模型 (gemini-2.5-pro)');

    // 5. soModeConnOptions includes model names on saved connections
    const opts = soModeConnOptions(sandbox._settings, sandbox._profiles);
    const savedOpt = opts.find((o) => o.value === 'saved:强模型写作');
    assert.ok(savedOpt);
    assert.equal(savedOpt.label, '强模型写作 (claude-sonnet-4)');
    assert.equal(savedOpt.group, 'saved');
});

test('soSeedBuiltinDirectorCuratedPreset seeds non-destructively with zero write macros', () => {
    const seedBlock = sliceBetween(
        "const SO_BUILTIN_DIRECTOR_PRESET_NAME = '导演模式（二改·沙盒架构师）';",
        'function init() {'
    );
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(`${seedBlock}\nthis._exports = { SO_BUILTIN_DIRECTOR_PRESET_NAME, soSeedBuiltinDirectorCuratedPreset };`, sandbox);
    const { SO_BUILTIN_DIRECTOR_PRESET_NAME, soSeedBuiltinDirectorCuratedPreset } = sandbox._exports;

    const settings = { curatedPresets: {} };
    assert.equal(soSeedBuiltinDirectorCuratedPreset(settings), true);
    const entry = settings.curatedPresets[SO_BUILTIN_DIRECTOR_PRESET_NAME];
    assert.ok(entry);
    assert.ok(Array.isArray(entry.items) && entry.items.length === 4);

    const allText = entry.items.map((x) => x.content || '').join('\n');
    assert.doesNotMatch(allText, /\{\{\s*(?:setvar|addvar|setglobalvar|addglobalvar|setlocalvar|addlocalvar)::/i);
    assert.doesNotMatch(allText, /防剧透门控|叙事重力|人设锁|脱戏|工具人|OOC/);

    // Non-destructive on second call
    entry.customMarker = 'keep-me';
    assert.equal(soSeedBuiltinDirectorCuratedPreset(settings), false);
    assert.equal(settings.curatedPresets[SO_BUILTIN_DIRECTOR_PRESET_NAME].customMarker, 'keep-me');
});

test('StoryOracleAPI.run modeId forwarding, connections API, out.connMode, LoreCodex & AutoRewrite hooks exist', () => {
    assert.match(src, /run:\s*\(messages,\s*opts\)\s*=>\s*soCallModel\(messages,\s*\{\s*\.\.\.\(opts \|\| \{\}\),\s*modeId:\s*\(opts && opts\.modeId\)\s*\?\s*opts\.modeId\s*:\s*'main'\s*\}\)/);
    assert.match(src, /connections:\s*\{[\s\S]*?listOptions\(\)[\s\S]*?getModeSelection\(modeId\)[\s\S]*?setModeSelection\(modeId,\s*value\)[\s\S]*?getResolvedSummary\(modeId\)[\s\S]*?openConnectionSettings\(focusModeId\)/);
    assert.match(src, /soHookBus\.emit\('connections-change'/);
    assert.match(src, /if \(out && typeof out === 'object' && typeof out\.connMode === 'string' && out\.connMode\)/);
    assert.match(src, /globalThis\.AutoRewriteAPI\.shouldDeferPostReply\(Number\(messageId\)\)/);
    assert.match(src, /globalThis\.AutoRewriteAPI\.shouldDeferPostReply\(Number\(id\)\)/);
    assert.match(src, /lore:\s*\{[\s\S]*?listCorpora[\s\S]*?getBindingState[\s\S]*?setBindingState[\s\S]*?askLibrarian[\s\S]*?runDirectorWithLibrarian/);
    assert.match(src, /soGatherLoreForTask\(/);
});

test('Two-tier Director -> LoreCodex Librarian (<lore_call> queries -> askLibrarian) works across Direct/Profile', async () => {
    const loreEngineBlock = sliceBetween(
        'const SO_LORE_DIRECTOR_GUIDE = [',
        'function soExposeHookApi() {'
    );

    const librarianCalls = [];
    const modelCalls = [];
    const statuses = [];

    const mockLoreApi = {
        getBindingState: () => ({
            enabled: true,
            activeCorpusId: 'oregairu',
            activeCorpusName: '我的青春恋爱喜剧果然有问题',
            effectiveMaxOrder: 5,
        }),
        listCorpora: async () => [{ id: 'oregairu', name: '我的青春恋爱喜剧果然有问题', arcCount: 12, sceneCount: 60 }],
        askLibrarian: async (req) => {
            librarianCalls.push(req);
            return {
                ok: true,
                corpusId: 'oregairu',
                corpusName: '我的青春恋爱喜剧果然有问题',
                engineUsed: '司书模型检索',
                authorStyle: { workTitle: '我的青春恋爱喜剧果然有问题', proseDigestText: '第一人称自嘲与言外之意' },
                results: [
                    {
                        query: req.queries[0],
                        guide: '第4章日常细节与第9章后续伏笔核对完成。',
                        scenes: [
                            {
                                node_id: 's_04',
                                order: 4,
                                timelineLabel: '[第 4 章 · 当前及过往进度]',
                                arc_title: '侍奉部日常',
                                title: '罐装咖啡',
                                text: '“MAX咖啡太甜了。”雪之下把茶杯放回托盘。',
                            },
                            {
                                node_id: 's_09',
                                order: 9,
                                timelineLabel: '[第 9 章 · 后续原著章节（供核对伏笔与防止前后冲突，勿在本章提前上演）]',
                                arc_title: '修学旅行后',
                                title: '未说破的心意',
                                text: '后续原文伏笔：两人仍维持表面平静，未提前挑明心意。',
                            },
                        ],
                    },
                ],
                formattedEvidenceText:
                    '[第 4 章 · 当前及过往进度] “MAX咖啡太甜了。”雪之下把茶杯放回托盘。\n'
                    + '[第 9 章 · 后续原著章节（供核对伏笔与防止前后冲突，勿在本章提前上演）] 后续原文伏笔：两人仍维持表面平静，未提前挑明心意。',
            };
        },
    };

    let hopIdx = 0;
    const sandbox = {
        console,
        window: { parent: { LoreCodexAPI: mockLoreApi } },
        soCallModel: async (messages, opts) => {
            modelCalls.push({ modeId: opts.modeId, stream: opts.stream, messages });
            if (opts.stream === false) {
                hopIdx++;
                if (hopIdx === 1) {
                    return '<lore_call>{"queries":["侍奉部喝茶与罐装咖啡的日常互动","后续章节两人关系转折与伏笔核对"]}</lore_call>';
                }
                return '<lore_done>已通过司书检索核对完当前与后续伏笔原文。</lore_done>';
            }
            return '最终大纲或导演回答正文';
        },
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${loreEngineBlock}\nthis._exports = { getLoreCodexAPI, soParseLoreQueries, soGatherLoreViaLibrarian, soRunDirectorWithLibrarian };`,
        sandbox
    );
    const { getLoreCodexAPI, soParseLoreQueries, soRunDirectorWithLibrarian } = sandbox._exports;

    // Cross-window parent lookup
    assert.equal(getLoreCodexAPI(), mockLoreApi);

    // Parser handles <lore_call> JSON queries + <lore_query> fallback
    const parsed = soParseLoreQueries(
        '<lore_call>```json\n{"queries":["雪之下当前态度","后续文化祭伏笔"]}\n```</lore_call>'
        + '<lore_query>比企谷自嘲习惯</lore_query>'
    );
    assert.deepEqual([...parsed], ['雪之下当前态度', '后续文化祭伏笔', '比企谷自嘲习惯']);

    // Full Two-Tier Director -> Librarian run using modeId: 'outline'
    const result = await soRunDirectorWithLibrarian(
        [
            { role: 'system', content: '你是大纲编写助手。' },
            { role: 'user', content: '帮我接着侍奉部喝茶那段写下一章大纲' },
        ],
        {
            modeId: 'outline',
            stream: true,
            withMeta: true,
            onStatus: (s) => statuses.push(s),
        }
    );

    assert.equal(result.text, '最终大纲或导演回答正文');
    assert.equal(result.lore.ok, true);
    assert.equal(result.lore.bound, true);
    assert.equal(result.lore.engineUsed, '司书模型检索');
    assert.equal(result.lore.matchedSceneCount, 2);
    assert.equal(librarianCalls.length, 1);
    assert.deepEqual([...librarianCalls[0].queries], ['侍奉部喝茶与罐装咖啡的日常互动', '后续章节两人关系转折与伏笔核对']);
    assert.equal(librarianCalls[0].currentOrder, 5);
    assert.match(result.lore.contextBlock, /MAX咖啡太甜了/);
    assert.match(result.lore.contextBlock, /后续原文伏笔/);
    assert.ok(statuses.some((s) => s.includes('LoreCodex 检索模型')));

    // Every model call used Story Oracle's 'outline' modeId!
    assert.equal(modelCalls.length, 3);
    for (const c of modelCalls) assert.equal(c.modeId, 'outline');

    // Final model call received the Librarian's full past + future evidence
    const finalCall = modelCalls.at(-1);
    assert.match(finalCall.messages[0].content, /LoreCodex 司书检索模型查证结果/);
    assert.match(finalCall.messages[0].content, /后续原文伏笔/);
});
