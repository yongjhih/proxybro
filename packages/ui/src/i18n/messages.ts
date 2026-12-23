import type { Locale } from '@proxybro/core';

export interface AppMessages {
  readonly appName: string;
  readonly connected: string;
  readonly previewMode: string;
  readonly browseModeHint: string;
  readonly reconnect: string;
  readonly filterPlaceholder: string;
  readonly copyLink: string;
  readonly copiedLink: string;
  readonly simulateTraffic: string;
  readonly simulatingTraffic: string;
  readonly recordingPause: string;
  readonly recordingPaused: string;
  readonly recordingResume: string;
  readonly rulesAndSettings: string;
  readonly languageLabel: string;
  readonly themeToggle: string;
  readonly showArchived: string;
  readonly archiveCurrentList: string;
  readonly jumpToSelected: string;
  readonly archiveSelected: string;
  readonly archiveRange: string;
  readonly unarchiveAll: string;
  readonly deleteArchivedAll: string;
  readonly toggleStreamItemsHint: string;
  readonly toggleGroupItemsHint: string;
  readonly groupExpandLabel: string;
  readonly groupCollapseLabel: string;
  readonly streamFrameSelected: string;
  readonly streamShowAllFrames: string;
  readonly timelineZoomIn: string;
  readonly timelineZoomOut: string;
  readonly timelineZoomReset: string;
  readonly timelineZoomToSelection: string;
  readonly timelineTrackHosts: string;
  readonly timelineTrackClients: string;
  readonly paneSidebar: string;
  readonly paneTraffic: string;
  readonly paneInspector: string;
  readonly paneAiChat: string;
  readonly sectionClients: string;
  readonly sectionHosts: string;
  readonly sectionStreams: string;
  readonly sectionMocks: string;
  readonly sectionHeaders: string;
  readonly sectionStreamRules: string;
  readonly allClients: string;
  readonly allHosts: string;
  readonly clearFilters: string;
  readonly timelineTitle: string;
  readonly timelineClearRange: string;
  readonly timelineDragHint: string;
  readonly timelineVisibleFrame: string;
  readonly colStatus: string;
  readonly colMethod: string;
  readonly colPath: string;
  readonly colHost: string;
  readonly colUrl: string;
  readonly colClient: string;
  readonly colChanges: string;
  readonly colWaterfall: string;
  readonly colTime: string;
  readonly colSeq: string;
  readonly columnsCustomize: string;
  readonly columnsReset: string;
  readonly columnsResizeHint: string;
  readonly emptyTrafficTitle: string;
  readonly emptyTrafficHint: string;
  readonly selectRecordHint: string;
  readonly tabOverview: string;
  readonly tabHeaders: string;
  readonly tabBody: string;
  readonly tabStream: string;
  readonly tabMutations: string;
  readonly actionMockFromResponse: string;
  readonly actionResend: string;
  readonly actionArchive: string;
  readonly actionUnarchive: string;
  readonly actionDelete: string;
  readonly revealSecret: string;
  readonly hideSecret: string;
  readonly requestHeaders: string;
  readonly responseHeaders: string;
  readonly requestBody: string;
  readonly responseBody: string;
  readonly bodyDecodedProtobuf: string;
  readonly bodyDecodedBase64: string;
  readonly bodyRaw: string;
  readonly bodyRejsonLabel: string;
  readonly bodyReencodeMockHint: string;
  readonly bodyFormat: string;
  readonly bodyRevert: string;
  readonly bodyWrap: string;
  readonly bodyLineNumbers: string;
  readonly bodyExpandAll: string;
  readonly bodyCollapseAll: string;
  readonly bodyVimMode: string;
  readonly vimCommandPlaceholder: string;
  readonly vimSearchPlaceholder: string;
  readonly vimGlobalHint: string;
  readonly bodySaveToMock: string;
  readonly bodySavedToMock: string;
  readonly bodyCopy: string;
  readonly bodyCopied: string;
  readonly bodyInvalidJson: string;
  readonly timingWaiting: string;
  readonly timingDownloading: string;
  readonly timingTotal: string;
  readonly noMutations: string;
  readonly noBody: string;
  readonly streamInjectPlaceholder: string;
  readonly streamSendToClient: string;
  readonly streamSendToServer: string;
  readonly streamCloseReset: string;
  readonly streamCloseWs: string;
  readonly dialogRulesTitle: string;
  readonly dialogRulesDesc: string;
  readonly dialogSettingsTitle: string;
  readonly dialogSettingsDesc: string;
  readonly dialogMockTitle: string;
  readonly dialogMockDesc: string;
  readonly editMock: string;
  readonly updateMock: string;
  readonly saveAsNewMock: string;
  readonly newMock: string;
  readonly tabMocks: string;
  readonly tabHeaderRules: string;
  readonly tabStreamRules: string;
  readonly tabSecurity: string;
  readonly tabAppearance: string;
  readonly tabSettings: string;
  readonly themePresetLabel: string;
  readonly themePresetDefault: string;
  readonly themePresetMacosStudio: string;
  readonly themePresetMidnight: string;
  readonly themePresetPaper: string;
  readonly syntaxThemeLabel: string;
  readonly layoutSectionTitle: string;
  readonly inspectorPositionLabel: string;
  readonly positionRight: string;
  readonly positionBottom: string;
  readonly positionLeft: string;
  readonly toggleSidebarLabel: string;
  readonly toggleInspectorLabel: string;
  readonly foldLayoutLabel: string;
  readonly foldLayoutHint: string;
  readonly foldLayoutAuto: string;
  readonly foldLayoutBook: string;
  readonly foldLayoutTabletop: string;
  readonly foldLayoutTabletSplit: string;
  readonly postureLabelPhone: string;
  readonly postureLabelTabletPortrait: string;
  readonly postureLabelTabletLandscape: string;
  readonly postureLabelFoldBook: string;
  readonly postureLabelFoldTabletop: string;
  readonly postureLabelDesktop: string;
  readonly workspaceModeTraffic: string;
  readonly workspaceModeWorkbench: string;
  readonly actionOpenInWorkbench: string;
  readonly workbenchEnvs: string;
  readonly workbenchNoEnv: string;
  readonly workbenchEditEnv: string;
  readonly workbenchNewEnv: string;
  readonly workbenchCollections: string;
  readonly workbenchImport: string;
  readonly workbenchImportPlaceholder: string;
  readonly workbenchImportAction: string;
  readonly workbenchNewCollectionPlaceholder: string;
  readonly workbenchEmptyCollections: string;
  readonly workbenchRunCollection: string;
  readonly workbenchViaProxy: string;
  readonly workbenchSend: string;
  readonly workbenchSending: string;
  readonly workbenchSaved: string;
  readonly workbenchAiSkills: string;
  readonly workbenchAiApply: string;
  readonly workbenchAiApplied: string;
  readonly workbenchAssertions: string;
  readonly workbenchExtractors: string;
  readonly workbenchAddAssertion: string;
  readonly workbenchAddExtractor: string;
  readonly workbenchEmptyResponse: string;
  readonly workbenchParams: string;
  readonly actionEditResend: string;
  readonly resendEditorTitle: string;
  readonly resendQueryParams: string;
  readonly resendAddQuery: string;
  readonly resendAddHeader: string;
  readonly resendSendEdited: string;
  readonly toggleTimelineLabel: string;
  readonly groupingSectionTitle: string;
  readonly streamGroupKeyLabel: string;
  readonly streamGroupModeAuto: string;
  readonly streamGroupModeEventOnly: string;
  readonly streamGroupModeJsonFields: string;
  readonly streamGroupModeExact: string;
  readonly streamGroupFieldsLabel: string;
  readonly restGroupKeyLabel: string;
  readonly restGroupModeDefault: string;
  readonly restGroupModeEndpointStatus: string;
  readonly restGroupModeEndpoint: string;
  readonly restGroupModeHost: string;
  readonly addMock: string;
  readonly addHeaderRule: string;
  readonly addStreamRule: string;
  readonly fieldName: string;
  readonly fieldMethod: string;
  readonly fieldPattern: string;
  readonly fieldAction: string;
  readonly fieldStatus: string;
  readonly fieldBody: string;
  readonly fieldDelay: string;
  readonly fieldForwardTo: string;
  readonly fieldClients: string;
  readonly mockScopeSelected: string;
  readonly mockClientAddPlaceholder: string;
  readonly mockClientAddBtn: string;
  readonly mockNoClientsSelected: string;
  readonly fieldHeaderName: string;
  readonly fieldHeaderValue: string;
  readonly fieldOperation: string;
  readonly fieldMatch: string;
  readonly fieldReplacement: string;
  readonly save: string;
  readonly cancel: string;
  readonly hits: string;
  readonly proxyUrlLabel: string;
  readonly defaultProxyPortLabel: string;
  readonly apiKeyLabel: string;
  readonly apiKeyMemoryHint: string;
  readonly caDownload: string;
  readonly networkProfileLabel: string;
  readonly networkProfileNone: string;
  readonly networkProfileCustomAdd: string;
  readonly networkProfileLatency: string;
  readonly networkProfileDownKbps: string;
  readonly networkProfileUpKbps: string;
  readonly multiServersTitle: string;
  readonly multiServersHint: string;
  readonly multiServerAddBtn: string;
  readonly multiServerNamePlaceholder: string;
  readonly multiServerUrlPlaceholder: string;
  readonly multiServerPrimary: string;
  readonly multiServerSetPrimary: string;
  readonly multiServerOnline: string;
  readonly multiServerOffline: string;
  readonly failoverRelayTitle: string;
  readonly failoverRelayDesc: string;
  readonly failoverRelayEnable: string;
  readonly failoverRelayOnError: string;
  readonly failoverRelayOn5xx: string;
  readonly failoverRelayAddTarget: string;
  readonly failoverRelayEmpty: string;
  readonly mcpDirectTitle: string;
  readonly mcpDirectDesc: string;
  readonly mcpDirectCopyCmd: string;
  readonly validationErrorPrefix: string;
  // AI Chat
  readonly chatTitle: string;
  readonly chatSessionMarker: string;
  readonly chatScopeList: string;
  readonly chatMentionSelected: string;
  readonly chatQuickSummary: string;
  readonly chatWelcome: string;
  readonly chatYou: string;
  readonly chatAssistant: string;
  readonly chatPlaceholder: string;
  readonly chatSend: string;
  readonly chatQuickFailures: string;
  readonly chatQuickSlowest: string;
  readonly chatQuickChanges: string;
  readonly chatQuickMocks: string;
  readonly chatMcpReply: string;
  readonly chatAddMcpCta: string;
  readonly chatViewFocused: string;
  readonly chatSelectRecordFirst: string;
  readonly chatMockCreated: string;
  readonly chatMatchesSuffix: string;
  // Mutual Passkey & Security
  readonly pairRemoteButton: string;
  readonly hostPairTitle: string;
  readonly hostPairDesc: string;
  readonly hostPairApprovePasskey: string;
  readonly hostPairApprove: string;
  readonly remotePairTitle: string;
  readonly remotePairDesc: string;
  readonly remotePairStart: string;
  readonly remotePairReconnect: string;
  readonly remotePairReconnectHint: string;
  readonly remotePairVerifyClient: string;
  readonly pairDeviceLabel: string;
  readonly pairCodeLabel: string;
  readonly pairHostStatus: string;
  readonly pairOpenHostHint: string;
  readonly pairClientStatus: string;
  readonly pairVerified: string;
  readonly pairWaiting: string;
  readonly pairReject: string;
  readonly writePasskeyTitle: string;
  readonly writePasskeyDesc: string;
  readonly writePasskeyConfirm: string;
  readonly hostWritePasskeyTitle: string;
  readonly hostWritePasskeyDesc: string;
  readonly hostWritePasskeyConfirm: string;
  readonly securityLoopbackOnlyBanner: string;
  readonly securityRequireRemoteAuth: string;
  readonly securityRequireMutualPasskey: string;
  readonly securityRequireWritePasskey: string;
  readonly securityRequireLoopbackWritePasskey: string;
  readonly securityWriteGraceSeconds: string;
  readonly securitySessionTtlMinutes: string;
  readonly securityPairedSessions: string;
  readonly securityNoSessions: string;
  readonly securityRevoke: string;
}

export const MESSAGES: Record<Locale, AppMessages> = {
  'zh-TW': {
    appName: 'proxybro',
    connected: '已連線',
    previewMode: '瀏覽模式',
    browseModeHint: '未連線代理伺服器，目前為離線瀏覽模式——可自由使用「模擬流量」體驗分組、串流、ReJSON 與 Mock。',
    reconnect: '連線本機代理',
    filterPlaceholder: '篩選條件：詞彙、*、-排除、body:關鍵字（按 / 聚焦）',
    copyLink: '複製連結',
    copiedLink: '已複製',
    simulateTraffic: '模擬流量',
    simulatingTraffic: '發送中…',
    recordingPause: '暫停收錄',
    recordingPaused: '已暫停',
    recordingResume: '恢復收錄',
    rulesAndSettings: '設定',
    languageLabel: '語言',
    themeToggle: '切換明暗主題',
    showArchived: '顯示封存',
    archiveCurrentList: '封存',
    jumpToSelected: '回到選取',
    archiveSelected: '封存已選',
    archiveRange: '封存選區',
    unarchiveAll: '取消封存',
    deleteArchivedAll: '刪除封存',
    toggleStreamItemsHint: '於流量列表中依時間展開並混排串流訊息（點擊可取消勾選收合）',
    toggleGroupItemsHint: '合併連續相同的請求或串流訊息（點擊可取消勾選展開全部）',
    groupExpandLabel: '展開群組',
    groupCollapseLabel: '收合群組',
    streamFrameSelected: '已選取的串流訊息',
    streamShowAllFrames: '顯示全部',
    timelineZoomIn: '放大時間刻度',
    timelineZoomOut: '縮小時間刻度',
    timelineZoomReset: '重設縮放 (1×)',
    timelineZoomToSelection: '縮放至選區',
    timelineTrackHosts: '主機軌道',
    timelineTrackClients: '來源軌道',
    paneSidebar: '範圍',
    paneTraffic: '流量',
    paneInspector: '檢視',
    paneAiChat: 'AI 對話',
    sectionClients: '裝置與來源',
    sectionHosts: '主機',
    sectionStreams: '活躍串流',
    sectionMocks: 'Mock / 轉發規則',
    sectionHeaders: '請求標頭規則',
    sectionStreamRules: '串流規則',
    allClients: '全部來源',
    allHosts: '全部主機',
    clearFilters: '清除篩選',
    timelineTitle: '時間軸瀑布流',
    timelineClearRange: '重設區間',
    timelineDragHint: '拖曳選取時間範圍過濾',
    timelineVisibleFrame: '目前可視範圍',
    colStatus: '狀態',
    colMethod: '方法',
    colPath: '路徑',
    colHost: '主機',
    colUrl: '請求路徑',
    colClient: '來源',
    colChanges: '變更',
    colWaterfall: '瀑布流',
    colTime: '耗時',
    colSeq: '編號',
    columnsCustomize: '編輯欄位',
    columnsReset: '重設欄位',
    columnsResizeHint: '拖曳調整欄寬（雙擊重設）',
    emptyTrafficTitle: '目前沒有符合條件的流量記錄',
    emptyTrafficHint: '將瀏覽器、手機或指令列工具代理指向 127.0.0.1:8888，或放寬目前的篩選條件。',
    selectRecordHint: '選擇一筆流量記錄以檢視標頭、解碼內容、串流訊息與修改紀錄。',
    tabOverview: '總覽',
    tabHeaders: '標頭',
    tabBody: '內容',
    tabStream: '串流',
    tabMutations: '變更',
    actionMockFromResponse: '一鍵建立 Mock',
    actionResend: '重新發送',
    actionArchive: '封存',
    actionUnarchive: '取消封存',
    actionDelete: '刪除',
    revealSecret: '點擊顯示敏感內容',
    hideSecret: '隱藏敏感內容',
    requestHeaders: '請求標頭',
    responseHeaders: '回應標頭',
    requestBody: '請求內容',
    responseBody: '回應內容',
    bodyDecodedProtobuf: 'Protobuf 解碼（無 Schema）',
    bodyDecodedBase64: 'Base64 解碼',
    bodyRaw: '原始內容',
    bodyRejsonLabel: 'ReJSON 遞迴解碼',
    bodyReencodeMockHint: 'Mock 將自動還原原始編碼送出',
    bodyFormat: '美化',
    bodyRevert: '還原',
    bodyWrap: '自動換行',
    bodyLineNumbers: '行號',
    bodyExpandAll: '全部展開',
    bodyCollapseAll: '全部摺疊',
    bodyVimMode: 'Vim 模式',
    vimCommandPlaceholder: '輸入指令：sim | archive | unarchive | chat | mock | stream | group | clear | #編號',
    vimSearchPlaceholder: '搜尋內容（Enter 跳轉，n/N 下一個／上一個）',
    vimGlobalHint: 'j/k 移動 · gg/G 首尾 · / 搜尋 · : 指令 · Esc 返回 NORMAL',
    bodySaveToMock: '一鍵加入 Mock',
    bodySavedToMock: '已加入 Mock',
    bodyCopy: '複製',
    bodyCopied: '已複製',
    bodyInvalidJson: 'JSON 格式無效：',
    timingWaiting: '等待 (TTFB)',
    timingDownloading: '下載',
    timingTotal: '總計',
    noMutations: '此筆流量未經過 proxybro 修改。',
    noBody: '無內容',
    streamInjectPlaceholder: '輸入要注入的串流訊息內容…',
    streamSendToClient: '推送至用戶端',
    streamSendToServer: '推送至伺服器',
    streamCloseReset: 'TCP 斷線 (Reset)',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: '標頭與串流規則',
    dialogRulesDesc: '管理請求標頭規則（依協定區分）與 WebSocket / SSE 串流攔截規則。',
    dialogSettingsTitle: '設定',
    dialogSettingsDesc: '管理代理連線、多伺服器、MCP 接入、外觀佈局與安全 Passkey 設定。',
    dialogMockTitle: 'Mock / 轉發規則',
    dialogMockDesc: '新增或編輯單筆 Mock 回應、forwardTo 轉發重寫或阻擋規則。',
    editMock: '編輯 Mock',
    updateMock: '更新 Mock',
    saveAsNewMock: '另存為新 Mock',
    newMock: '新增 Mock',
    tabMocks: 'Mock / 轉發',
    tabHeaderRules: '標頭規則',
    tabStreamRules: '串流規則',
    tabSecurity: '安全與 Passkey',
    tabAppearance: '外觀與佈局',
    tabSettings: '連線設定',
    themePresetLabel: '佈景風格',
    themePresetDefault: 'proxybro 預設',
    themePresetMacosStudio: 'macOS 專業工具（類 Proxyman）',
    themePresetMidnight: '午夜靛藍',
    themePresetPaper: '暖紙閱讀',
    syntaxThemeLabel: '語法高亮風格',
    layoutSectionTitle: '區塊佈局與顯示',
    inspectorPositionLabel: '檢視詳情位置',
    positionRight: '右側',
    positionBottom: '下方',
    positionLeft: '左側',
    toggleSidebarLabel: '側邊欄',
    toggleInspectorLabel: '檢視詳情',
    foldLayoutLabel: '平板與折疊型態（Duo / Fold）',
    foldLayoutHint: '自動偵測單屏、平板直／橫向分欄、左右雙屏（書本）與上下雙屏（帳篷／桌立）折疊型態，亦可手動切換。',
    foldLayoutAuto: '自動偵測',
    foldLayoutBook: '雙屏書本 (左|右)',
    foldLayoutTabletop: '上下折疊 (上/下)',
    foldLayoutTabletSplit: '平板分欄',
    postureLabelPhone: '單屏',
    postureLabelTabletPortrait: '平板直向',
    postureLabelTabletLandscape: '平板橫向',
    postureLabelFoldBook: '雙屏書本',
    postureLabelFoldTabletop: '上下折疊',
    postureLabelDesktop: '桌面',
    workspaceModeTraffic: '流量監控',
    workspaceModeWorkbench: 'API 工作台',
    actionOpenInWorkbench: '在工作台編輯',
    workbenchEnvs: '環境變數',
    workbenchNoEnv: '無作用中環境',
    workbenchEditEnv: '編輯環境',
    workbenchNewEnv: '新增環境',
    workbenchCollections: 'API 集合 (Collections)',
    workbenchImport: '匯入',
    workbenchImportPlaceholder: '貼上 Postman v2.1 JSON、OpenAPI 3.x JSON 或 cURL 指令…',
    workbenchImportAction: '匯入集合',
    workbenchNewCollectionPlaceholder: '新增集合名稱…',
    workbenchEmptyCollections: '尚無集合，可從抓包詳情一鍵開啟或匯入 Postman / OpenAPI / cURL。',
    workbenchRunCollection: '執行整組集合測試',
    workbenchViaProxy: '經由 Proxy',
    workbenchSend: '發送',
    workbenchSending: '發送中…',
    workbenchSaved: '已儲存',
    workbenchAiSkills: 'AI 技能',
    workbenchAiApply: '一鍵套用',
    workbenchAiApplied: '已套用 AI 建議',
    workbenchAssertions: '斷言測試',
    workbenchExtractors: '變數擷取',
    workbenchAddAssertion: '新增斷言',
    workbenchAddExtractor: '新增變數擷取',
    workbenchEmptyResponse: '輸入 URL 或從左側集合／抓包詳情載入請求後，點擊「發送」查看回應與斷言結果。',
    workbenchParams: '查詢參數',
    actionEditResend: '編輯並重送',
    resendEditorTitle: '編輯並重新發送請求（修改 URL / Query / Headers / Body）',
    resendQueryParams: 'Query 參數',
    resendAddQuery: '新增 Query',
    resendAddHeader: '新增 Header',
    resendSendEdited: '發送修改後的請求',
    toggleTimelineLabel: '時間軸',
    groupingSectionTitle: '連續項目分組鍵（Group Key）',
    streamGroupKeyLabel: '串流事件分組鍵（Stream Event Group Key）',
    streamGroupModeAuto: '自動偵測（事件 + 結構鍵）',
    streamGroupModeEventOnly: '僅依事件名稱（event: / opcode）',
    streamGroupModeJsonFields: '自訂 JSON 欄位路徑',
    streamGroupModeExact: '完全相同內容',
    streamGroupFieldsLabel: 'JSON 欄位路徑（逗號分隔，例：type, symbol, data.step）',
    restGroupKeyLabel: 'REST 請求分組鍵（選用）',
    restGroupModeDefault: '預設（來源 + 方法 + 路徑 + Query + 狀態）',
    restGroupModeEndpointStatus: '端點 + 狀態碼（忽略 Query）',
    restGroupModeEndpoint: '僅依端點（忽略 Query 與狀態碼）',
    restGroupModeHost: '依主機合併（Host）',
    addMock: '新增 Mock / 轉發',
    addHeaderRule: '新增標頭規則',
    addStreamRule: '新增串流規則',
    fieldName: '規則名稱',
    fieldMethod: '方法',
    fieldPattern: 'URL 模式（* 單段、** 任意段）',
    fieldAction: '動作',
    fieldStatus: '狀態碼',
    fieldBody: '回應內容',
    fieldDelay: '延遲 (ms)',
    fieldForwardTo: '轉發目標 (forwardTo)',
    fieldClients: '套用的來源（Clients）',
    mockScopeSelected: '僅指定來源',
    mockClientAddPlaceholder: '自訂來源 ID（例：lan:192.168.1.42）',
    mockClientAddBtn: '加入',
    mockNoClientsSelected: '「僅指定來源」至少需勾選一個來源（拒絕自動套用至全部）。',
    fieldHeaderName: '標頭名稱',
    fieldHeaderValue: '標頭值',
    fieldOperation: '操作',
    fieldMatch: '比對文字',
    fieldReplacement: '替換內容',
    save: '儲存規則',
    cancel: '取消',
    hits: '命中',
    proxyUrlLabel: '本機或區網 proxybro 位址',
    defaultProxyPortLabel: '預設代理連接埠 (Port)',
    apiKeyLabel: 'API 金鑰（僅存於分頁記憶體，絕不寫入儲存空間）',
    apiKeyMemoryHint: '託管頁面金鑰透過 #key= 傳遞並立即從網址列移除。',
    caDownload: '下載 Root CA 憑證 (.pem)',
    networkProfileLabel: '慢速網路模擬',
    networkProfileNone: '正常網速',
    networkProfileCustomAdd: '套用自訂慢速',
    networkProfileLatency: '延遲 (ms)',
    networkProfileDownKbps: '下載 (KB/s)',
    networkProfileUpKbps: '上傳 (KB/s)',
    multiServersTitle: '多 Proxy Server 連線',
    multiServersHint: '可同時接上多個 proxybro 伺服器彙整流量，或隨時切換主控伺服器（API Key 僅暫存於記憶體）。',
    multiServerAddBtn: '新增伺服器',
    multiServerNamePlaceholder: '名稱（例：QA 機）',
    multiServerUrlPlaceholder: 'http://192.168.1.50:8888',
    multiServerPrimary: '主控',
    multiServerSetPrimary: '設為主控',
    multiServerOnline: '在線',
    multiServerOffline: '離線',
    failoverRelayTitle: '請求失敗自動 Relay 到其他 Proxy Server',
    failoverRelayDesc: '當本機 Proxy Server 請求上游失敗時，可選擇自動轉送至下方啟用的備援 Proxy Server。',
    failoverRelayEnable: '啟用請求失敗自動 Relay',
    failoverRelayOnError: '網路連線失敗時 Relay（逾時／拒絕連線）',
    failoverRelayOn5xx: '上游回傳 5xx 錯誤時 Relay',
    failoverRelayAddTarget: '新增 Relay 伺服器',
    failoverRelayEmpty: '尚未設定備援 Relay Proxy Server。',
    mcpDirectTitle: '直接透過 MCP 連接 AI Agent（免裝 CLI / Skills）',
    mcpDirectDesc: '啟動 serve 模式或 macOS App 後，直接執行下方任一 mcp add 指令即可讓 AI 檢視流量、建立 Mock、暫停收錄與聚焦畫面（另提供唯讀端點 /app/mcp）。',
    mcpDirectCopyCmd: '複製指令',
    validationErrorPrefix: '驗證失敗：',
    chatTitle: 'proxybro AI 助理',
    chatSessionMarker: 'proxybro MCP 對話（針對整個流量列表）',
    chatScopeList: '目前列表',
    chatMentionSelected: '提及選取項目',
    chatQuickSummary: '列表總結',
    chatWelcome: '預設針對「整個目前流量列表」對話（例如「列表總結」、「失敗請求」、「最慢請求」）；若要特別問某筆請求，可直接輸入 @#編號（如 @#2 為什麼失敗？）或點下方按鈕快速 @ 選取項目。',
    chatYou: '你',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: '針對整個列表提問，或輸入 @#2 針對單筆請求詢問／建立 Mock…',
    chatSend: '送出',
    chatQuickFailures: '失敗請求',
    chatQuickSlowest: '最慢請求',
    chatQuickChanges: '變更記錄',
    chatQuickMocks: 'Mock 列表',
    chatMcpReply: '本機代理提供 /mcp 與 /app/mcp；靜態文件站也提供 MCP Pages，點擊下方即可一鍵加入本機 ai-proxy。',
    chatAddMcpCta: '一鍵新增到 local ai-proxy',
    chatViewFocused: '已同步切換主畫面篩選條件。',
    chatSelectRecordFirst: '請先用 @#編號 指定要建立 Mock 的請求（例如 @#2 建立 503 mock），或點下方按鈕帶入選取項目。',
    chatMockCreated: '已針對該來源建立 Mock 規則',
    chatMatchesSuffix: '筆流量符合條件，已套用篩選。',
    pairRemoteButton: '雙向 Passkey 配對',
    hostPairTitle: '遠端裝置要求連線（主機 Passkey 確認）',
    hostPairDesc: '請核對遠端裝置上的 6 位驗證碼，並使用主機 Passkey 核准配對。',
    hostPairApprovePasskey: '驗證主機 Passkey 並核准',
    hostPairApprove: '核准配對',
    remotePairTitle: '遠端雙向 Passkey 認證',
    remotePairDesc: '非本機 loopback 連線需由主機與本裝置雙方彈出 Passkey 完成互相認證。',
    remotePairStart: '首次註冊此裝置（雙向 Passkey）',
    remotePairReconnect: '已註冊裝置：Passkey 直接重連',
    remotePairReconnectHint: '先前已配對註冊過此裝置？只需驗證一次本機裝置 Passkey 即可重新連線，無需主機再次確認。',
    remotePairVerifyClient: '驗證本裝置 Passkey',
    pairDeviceLabel: '裝置名稱',
    pairCodeLabel: '6 位配對驗證碼',
    pairHostStatus: '主機 Passkey 狀態',
    pairOpenHostHint: '請於 proxy 所在主機開啟本機管理頁完成 Passkey 核准：',
    pairClientStatus: '本裝置 Passkey 狀態',
    pairVerified: '已驗證',
    pairWaiting: '等待確認',
    pairReject: '拒絕',
    writePasskeyTitle: '寫入操作 Passkey 二次驗證',
    writePasskeyDesc: '遠端裝置執行寫入變更前，需再次透過本裝置 Passkey 確認授權。',
    writePasskeyConfirm: '使用 Passkey 授權寫入',
    hostWritePasskeyTitle: '本機寫入一次性 Passkey 認證',
    hostWritePasskeyDesc: 'localhost 讀取無需認證；首次寫入僅需驗證一次主機 Passkey，本次工作階段內免重複彈窗。',
    hostWritePasskeyConfirm: '驗證主機 Passkey（本次一次）',
    securityLoopbackOnlyBanner: '一般除錯寫入（Mock、標頭、慢速等）免重複驗證；僅「資安管理相關寫入」需驗證 Passkey（localhost 需主機 Passkey，非 localhost 需雙向 Passkey）。',
    securityRequireRemoteAuth: '限制 loopback 以外的遠端連線必須認證',
    securityRequireMutualPasskey: '啟用主機與遠端裝置雙向 Passkey 互相認證',
    securityRequireWritePasskey: '（選用嚴格模式）遠端一般寫入時亦要求驗證裝置 Passkey',
    securityRequireLoopbackWritePasskey: '（選用嚴格模式）localhost 一般寫入時亦要求驗證主機 Passkey',
    securityWriteGraceSeconds: '寫入 Passkey 免重驗寬限秒數（0 表示每次寫入皆驗證）',
    securitySessionTtlMinutes: '遠端已配對 Session 有效時間（分鐘）',
    securityPairedSessions: '已配對的遠端裝置',
    securityNoSessions: '目前沒有活躍的遠端配對裝置。',
    securityRevoke: '撤銷'
  },
  en: {
    appName: 'proxybro',
    connected: 'Connected',
    previewMode: 'Browse Mode',
    browseModeHint: 'Not connected — Browse Mode lets you freely play with Simulate Traffic, grouping, streams, ReJSON & local Mocks.',
    reconnect: 'Connect Proxy',
    filterPlaceholder: 'Filter: terms, *, -exclusion, body:word (press / to focus)',
    copyLink: 'Copy Link',
    copiedLink: 'Copied',
    simulateTraffic: 'Simulate',
    simulatingTraffic: 'Sending…',
    recordingPause: 'Pause Capture',
    recordingPaused: 'Paused',
    recordingResume: 'Resume Capture',
    rulesAndSettings: 'Settings',
    languageLabel: 'Language',
    themeToggle: 'Toggle Light/Dark Theme',
    showArchived: 'Archived',
    archiveCurrentList: 'Archive',
    jumpToSelected: 'Locate Selected',
    archiveSelected: 'Archive Selected',
    archiveRange: 'Archive Range',
    unarchiveAll: 'Unarchive',
    deleteArchivedAll: 'Delete Archived',
    toggleStreamItemsHint: 'Expand and interleave stream messages by time in the traffic list (click to unselect)',
    toggleGroupItemsHint: 'Group consecutive identical requests or stream messages (click to unselect)',
    groupExpandLabel: 'Expand group',
    groupCollapseLabel: 'Collapse group',
    streamFrameSelected: 'Selected Stream Message',
    streamShowAllFrames: 'Show all',
    timelineZoomIn: 'Zoom in timeline',
    timelineZoomOut: 'Zoom out timeline',
    timelineZoomReset: 'Reset zoom (1×)',
    timelineZoomToSelection: 'Zoom to range',
    timelineTrackHosts: 'Host Tracks',
    timelineTrackClients: 'Client Tracks',
    paneSidebar: 'Scope',
    paneTraffic: 'Traffic',
    paneInspector: 'Inspect',
    paneAiChat: 'AI Chat',
    sectionClients: 'Clients',
    sectionHosts: 'Hosts',
    sectionStreams: 'Active Streams',
    sectionMocks: 'Mocks / Forward',
    sectionHeaders: 'Header Rules',
    sectionStreamRules: 'Stream Rules',
    allClients: 'All clients',
    allHosts: 'All hosts',
    clearFilters: 'Clear filters',
    timelineTitle: 'Timeline Waterfall',
    timelineClearRange: 'Reset range',
    timelineDragHint: 'Drag to filter time range',
    timelineVisibleFrame: 'Visible viewport',
    colStatus: 'Status',
    colMethod: 'Method',
    colPath: 'Path',
    colHost: 'Host',
    colUrl: 'URL',
    colClient: 'Client',
    colChanges: 'Changes',
    colWaterfall: 'Waterfall',
    colTime: 'Time',
    colSeq: '#',
    columnsCustomize: 'Customize columns',
    columnsReset: 'Reset columns',
    columnsResizeHint: 'Drag to resize column (double-click to reset)',
    emptyTrafficTitle: 'No traffic matches the current filters',
    emptyTrafficHint: 'Point a browser, phone, or CLI tool at 127.0.0.1:8888 or broaden your filter.',
    selectRecordHint: 'Select a traffic record to inspect headers, decoded bodies, stream frames, and mutations.',
    tabOverview: 'Overview',
    tabHeaders: 'Headers',
    tabBody: 'Body',
    tabStream: 'Stream',
    tabMutations: 'Changes',
    actionMockFromResponse: 'Mock Response',
    actionResend: 'Resend',
    actionArchive: 'Archive',
    actionUnarchive: 'Unarchive',
    actionDelete: 'Delete',
    revealSecret: 'Click to reveal secret',
    hideSecret: 'Hide secret',
    requestHeaders: 'Request Headers',
    responseHeaders: 'Response Headers',
    requestBody: 'Request Body',
    responseBody: 'Response Body',
    bodyDecodedProtobuf: 'Schema-less Protobuf',
    bodyDecodedBase64: 'Base64 Decoded',
    bodyRaw: 'Raw Payload',
    bodyRejsonLabel: 'ReJSON',
    bodyReencodeMockHint: 'Mock auto re-encodes to original wire format',
    bodyFormat: 'Format',
    bodyRevert: 'Revert',
    bodyWrap: 'Wrap',
    bodyLineNumbers: 'Lines',
    bodyExpandAll: 'Expand all',
    bodyCollapseAll: 'Collapse all',
    bodyVimMode: 'Vim',
    vimCommandPlaceholder: 'Command: sim | archive | unarchive | chat | mock | stream | group | clear | #N',
    vimSearchPlaceholder: 'Search body (Enter to jump, n/N next/prev)',
    vimGlobalHint: 'j/k move · gg/G top/end · / search · : command · Esc normal',
    bodySaveToMock: 'Add to Mock',
    bodySavedToMock: 'Added to Mock',
    bodyCopy: 'Copy',
    bodyCopied: 'Copied',
    bodyInvalidJson: 'Invalid JSON: ',
    timingWaiting: 'Waiting (TTFB)',
    timingDownloading: 'Downloading',
    timingTotal: 'Total',
    noMutations: 'proxybro did not modify this traffic record.',
    noBody: 'Empty body',
    streamInjectPlaceholder: 'Message payload to send on this stream…',
    streamSendToClient: 'Send to Client',
    streamSendToServer: 'Send to Server',
    streamCloseReset: 'TCP Reset',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: 'Header & Stream Rules',
    dialogRulesDesc: 'Manage scheme-aware request header rules and WebSocket/SSE stream rules.',
    dialogSettingsTitle: 'Settings',
    dialogSettingsDesc: 'Configure proxy connections, multi-server relay, MCP connect, appearance & layout, and Passkey security.',
    dialogMockTitle: 'Mock / Rewrite Rules',
    dialogMockDesc: 'Create or edit mock responses, forwardTo rewrites, or network block rules.',
    editMock: 'Edit Mock',
    updateMock: 'Update Mock',
    saveAsNewMock: 'Add as New',
    newMock: 'New Mock',
    tabMocks: 'Mocks / Forward',
    tabHeaderRules: 'Headers',
    tabStreamRules: 'Streams',
    tabSecurity: 'Security & Passkey',
    tabAppearance: 'Appearance & Layout',
    tabSettings: 'Connection',
    themePresetLabel: 'Theme Style',
    themePresetDefault: 'proxybro Default',
    themePresetMacosStudio: 'macOS Studio (Proxyman-like)',
    themePresetMidnight: 'Midnight Indigo',
    themePresetPaper: 'Warm Paper',
    syntaxThemeLabel: 'Syntax Highlight Style',
    layoutSectionTitle: 'Pane Layout & Visibility',
    inspectorPositionLabel: 'Inspector Position',
    positionRight: 'Right',
    positionBottom: 'Bottom',
    positionLeft: 'Left',
    toggleSidebarLabel: 'Sidebar',
    toggleInspectorLabel: 'Inspector',
    foldLayoutLabel: 'Tablet & Foldable Posture (Duo / Fold)',
    foldLayoutHint: 'Auto-adapts to Phone, Tablet Portrait/Landscape, Dual-Screen Book (L|R), and Tabletop/Tent (T/B) postures, or override manually.',
    foldLayoutAuto: 'Auto',
    foldLayoutBook: 'Book (L|R)',
    foldLayoutTabletop: 'Tabletop (T/B)',
    foldLayoutTabletSplit: 'Tablet Split',
    postureLabelPhone: 'Phone',
    postureLabelTabletPortrait: 'Tablet Portrait',
    postureLabelTabletLandscape: 'Tablet',
    postureLabelFoldBook: 'Book Fold',
    postureLabelFoldTabletop: 'Tabletop Fold',
    postureLabelDesktop: 'Desktop',
    workspaceModeTraffic: 'Traffic',
    workspaceModeWorkbench: 'Workbench',
    actionOpenInWorkbench: 'Open in Workbench',
    workbenchEnvs: 'Environments',
    workbenchNoEnv: 'No Environment',
    workbenchEditEnv: 'Edit Env',
    workbenchNewEnv: 'New Env',
    workbenchCollections: 'Collections',
    workbenchImport: 'Import',
    workbenchImportPlaceholder: 'Paste Postman v2.1 JSON, OpenAPI 3.x JSON, or a cURL command…',
    workbenchImportAction: 'Import Collection',
    workbenchNewCollectionPlaceholder: 'New collection name…',
    workbenchEmptyCollections: 'No collections yet. Open any captured request in Workbench or import Postman / OpenAPI / cURL.',
    workbenchRunCollection: 'Run Collection',
    workbenchViaProxy: 'Via Proxy',
    workbenchSend: 'Send',
    workbenchSending: 'Sending…',
    workbenchSaved: 'Saved',
    workbenchAiSkills: 'AI Skills',
    workbenchAiApply: 'Apply Suggestion',
    workbenchAiApplied: 'Applied AI suggestion',
    workbenchAssertions: 'Tests',
    workbenchExtractors: 'Extractors',
    workbenchAddAssertion: 'Add Assertion',
    workbenchAddExtractor: 'Add Extractor',
    workbenchEmptyResponse: 'Enter a URL or open any captured request, then click Send to inspect response & assertion results.',
    workbenchParams: 'Params',
    actionEditResend: 'Edit & Resend',
    resendEditorTitle: 'Edit & Resend Request (URL / Query Params / Headers / Body)',
    resendQueryParams: 'Query Params',
    resendAddQuery: 'Add Query',
    resendAddHeader: 'Add Header',
    resendSendEdited: 'Send Edited Request',
    toggleTimelineLabel: 'Timeline',
    groupingSectionTitle: 'Grouping Key Rules',
    streamGroupKeyLabel: 'Stream Event Group Key',
    streamGroupModeAuto: 'Auto (event + JSON discriminator)',
    streamGroupModeEventOnly: 'Event name / opcode only',
    streamGroupModeJsonFields: 'Custom JSON field paths',
    streamGroupModeExact: 'Exact payload match',
    streamGroupFieldsLabel: 'JSON field paths (comma-separated, e.g. type, symbol, data.step)',
    restGroupKeyLabel: 'REST Request Group Key (Optional)',
    restGroupModeDefault: 'Default (Client + Method + Path + Query + Status)',
    restGroupModeEndpointStatus: 'Method + Host + Path + Status (ignore query)',
    restGroupModeEndpoint: 'Method + Host + Path only',
    restGroupModeHost: 'Group by Host',
    addMock: 'Add Mock / Forward',
    addHeaderRule: 'Add Header Rule',
    addStreamRule: 'Add Stream Rule',
    fieldName: 'Rule Name',
    fieldMethod: 'Method',
    fieldPattern: 'URL Pattern (* one segment, ** any)',
    fieldAction: 'Action',
    fieldStatus: 'Status',
    fieldBody: 'Response Body',
    fieldDelay: 'Delay (ms)',
    fieldForwardTo: 'Forward To URL',
    fieldClients: 'Target Clients',
    mockScopeSelected: 'Selected clients',
    mockClientAddPlaceholder: 'Add client ID (e.g. lan:192.168.1.42)',
    mockClientAddBtn: 'Add',
    mockNoClientsSelected: 'Select at least one client when using "Selected clients" (refusing silent widening to all).',
    fieldHeaderName: 'Header Name',
    fieldHeaderValue: 'Header Value',
    fieldOperation: 'Operation',
    fieldMatch: 'Match Substring',
    fieldReplacement: 'Replacement',
    save: 'Save Rule',
    cancel: 'Cancel',
    hits: 'hits',
    proxyUrlLabel: 'Local or LAN proxybro URL',
    defaultProxyPortLabel: 'Default Proxy Port',
    apiKeyLabel: 'API Key (in-memory only, never stored in web storage)',
    apiKeyMemoryHint: 'Hosted links pass #key= in the fragment and scrub the address bar immediately.',
    caDownload: 'Download Root CA (.pem)',
    networkProfileLabel: 'Throttling',
    networkProfileNone: 'No throttling',
    networkProfileCustomAdd: 'Apply custom profile',
    networkProfileLatency: 'Latency (ms)',
    networkProfileDownKbps: 'Download (KB/s)',
    networkProfileUpKbps: 'Upload (KB/s)',
    multiServersTitle: 'Multi-Proxy Server Connections',
    multiServersHint: 'Connect to multiple proxybro servers simultaneously to aggregate traffic or switch your primary server (keys stay in memory only).',
    multiServerAddBtn: 'Add Server',
    multiServerNamePlaceholder: 'Name (e.g. QA Mac)',
    multiServerUrlPlaceholder: 'http://192.168.1.50:8888',
    multiServerPrimary: 'Primary',
    multiServerSetPrimary: 'Set Primary',
    multiServerOnline: 'Online',
    multiServerOffline: 'Offline',
    failoverRelayTitle: 'Failover Relay to Peer Proxy Servers',
    failoverRelayDesc: 'When this proxy server fails to reach an upstream host, automatically relay the request to enabled peer proxy servers below.',
    failoverRelayEnable: 'Enable failover relay on request failure',
    failoverRelayOnError: 'Relay on network / connection error',
    failoverRelayOn5xx: 'Relay on upstream 5xx response',
    failoverRelayAddTarget: 'Add Relay Target',
    failoverRelayEmpty: 'No failover relay peer servers configured yet.',
    mcpDirectTitle: 'Direct AI Agent MCP Connect (No CLI / Skill Install Needed)',
    mcpDirectDesc: 'Once proxybro is running in serve mode or macOS App, run any mcp add command below to let AI inspect traffic, create mocks, pause capture, and focus views (read-only at /app/mcp).',
    mcpDirectCopyCmd: 'Copy',
    validationErrorPrefix: 'Validation refused: ',
    chatTitle: 'proxybro AI Assistant',
    chatSessionMarker: 'proxybro MCP Chat (Whole Traffic List)',
    chatScopeList: 'Current list',
    chatMentionSelected: 'Mention selected',
    chatQuickSummary: 'List Summary',
    chatWelcome: 'Chat covers the entire current traffic list by default (try "List Summary", "Failures", or "Slowest"). To ask about a specific item, mention it with @#N (e.g. "@#2 why did it fail?") or click the @#N chip below.',
    chatYou: 'You',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: 'Ask about the whole traffic list, or mention @#2 to inspect or mock a specific item…',
    chatSend: 'Send',
    chatQuickFailures: 'Failures',
    chatQuickSlowest: 'Slowest',
    chatQuickChanges: 'Changes',
    chatQuickMocks: 'Mocks',
    chatMcpReply: 'Local proxy exposes /mcp and /app/mcp. The static docs site also ships an MCP Page — click below to add it to local ai-proxy.',
    chatAddMcpCta: 'Add to local ai-proxy',
    chatViewFocused: 'Synced the main traffic view.',
    chatSelectRecordFirst: 'Mention a specific record with @#N (e.g. "@#2 create 503 mock") or click the @#N chip below.',
    chatMockCreated: 'Created scoped mock rule',
    chatMatchesSuffix: 'matching record(s); view filter applied.',
    pairRemoteButton: 'Mutual Passkey Pair',
    hostPairTitle: 'Remote Device Pairing (Host Passkey)',
    hostPairDesc: 'Match the 6-digit code shown on the remote device and confirm with this host Passkey.',
    hostPairApprovePasskey: 'Verify Host Passkey & Approve',
    hostPairApprove: 'Approve Pairing',
    remotePairTitle: 'Mutual Passkey Authentication',
    remotePairDesc: 'Non-loopback clients require mutual Passkey verification on both the proxy host and this device.',
    remotePairStart: 'Register New Device (Mutual Passkey)',
    remotePairReconnect: 'Reconnect with Registered Passkey',
    remotePairReconnectHint: 'Already registered this device before? Sign in with your device Passkey directly without host approval.',
    remotePairVerifyClient: 'Verify Device Passkey',
    pairDeviceLabel: 'Device Label',
    pairCodeLabel: '6-Digit Verification Code',
    pairHostStatus: 'Host Passkey',
    pairOpenHostHint: 'Approve this code on the proxy server loopback App:',
    pairClientStatus: 'This Device Passkey',
    pairVerified: 'Verified',
    pairWaiting: 'Waiting',
    pairReject: 'Reject',
    writePasskeyTitle: 'Write Passkey Re-Verification',
    writePasskeyDesc: 'Confirm with this device Passkey before writing changes to the proxy server.',
    writePasskeyConfirm: 'Authorize Write with Passkey',
    hostWritePasskeyTitle: 'Localhost One-Time Write Passkey',
    hostWritePasskeyDesc: 'Reading on localhost needs no authentication. Verify your Host Passkey once to unlock writes for this session.',
    hostWritePasskeyConfirm: 'Verify Host Passkey Once',
    securityLoopbackOnlyBanner: 'General debugging writes need no extra Passkey once connected. Security-management writes require Host Passkey on localhost and Mutual Passkey on non-localhost.',
    securityRequireRemoteAuth: 'Require authentication for all non-loopback clients',
    securityRequireMutualPasskey: 'Require mutual Host + Client Passkey pairing',
    securityRequireWritePasskey: '(Optional strict) Require Client Passkey on all remote writes',
    securityRequireLoopbackWritePasskey: '(Optional strict) Require Host Passkey on all localhost writes',
    securityWriteGraceSeconds: 'Write Passkey grace window in seconds (0 = every write)',
    securitySessionTtlMinutes: 'Paired session lifetime (minutes)',
    securityPairedSessions: 'Paired Remote Sessions',
    securityNoSessions: 'No active remote sessions.',
    securityRevoke: 'Revoke'
  },
  ja: {
    appName: 'proxybro',
    connected: '接続済み',
    previewMode: '閲覧モード',
    browseModeHint: 'プロキシ未接続のため閲覧モードです。「模擬通信」でグルーピング・ReJSON・モックを自由に試せます。',
    reconnect: 'プロキシへ接続',
    filterPlaceholder: '絞り込み：語句、*、-除外、body:キーワード（/ で移動）',
    copyLink: 'リンクをコピー',
    copiedLink: 'コピー済み',
    simulateTraffic: '模擬通信',
    simulatingTraffic: '送信中…',
    recordingPause: '記録を一時停止',
    recordingPaused: '一時停止中',
    recordingResume: '記録を再開',
    rulesAndSettings: '設定',
    languageLabel: '言語',
    themeToggle: 'ライト／ダーク切替',
    showArchived: 'アーカイブ表示',
    archiveCurrentList: 'アーカイブ',
    jumpToSelected: '選択へ移動',
    archiveSelected: '選択分をアーカイブ',
    archiveRange: '選択範囲をアーカイブ',
    unarchiveAll: 'アーカイブ解除',
    deleteArchivedAll: 'アーカイブを削除',
    toggleStreamItemsHint: 'ストリームメッセージを通信一覧へ時系列で展開表示（クリックで解除）',
    toggleGroupItemsHint: '連続する同一リクエスト／ストリームメッセージをグループ化（クリックで解除）',
    groupExpandLabel: 'グループを展開',
    groupCollapseLabel: 'グループを折畳',
    streamFrameSelected: '選択中のストリームメッセージ',
    streamShowAllFrames: 'すべて表示',
    timelineZoomIn: 'タイムライン拡大',
    timelineZoomOut: 'タイムライン縮小',
    timelineZoomReset: 'ズーム解除 (1×)',
    timelineZoomToSelection: '選択範囲へズーム',
    timelineTrackHosts: 'ホストトラック',
    timelineTrackClients: 'クライアントトラック',
    paneSidebar: 'スコープ',
    paneTraffic: '通信',
    paneInspector: '詳細',
    paneAiChat: 'AI チャット',
    sectionClients: 'クライアント',
    sectionHosts: 'ホスト',
    sectionStreams: 'アクティブストリーム',
    sectionMocks: 'モック／転送',
    sectionHeaders: 'ヘッダールール',
    sectionStreamRules: 'ストリームルール',
    allClients: 'すべてのクライアント',
    allHosts: 'すべてのホスト',
    clearFilters: '条件をクリア',
    timelineTitle: 'タイムライン・ウォーターフォール',
    timelineClearRange: '範囲リセット',
    timelineDragHint: 'ドラッグで時間範囲を絞り込み',
    timelineVisibleFrame: '現在の表示範囲',
    colStatus: '状態',
    colMethod: 'メソッド',
    colPath: 'パス',
    colHost: 'ホスト',
    colUrl: 'URL',
    colClient: '送信元',
    colChanges: '改変',
    colWaterfall: 'ウォーターフォール',
    colTime: '時間',
    colSeq: '#',
    columnsCustomize: '列を編集',
    columnsReset: '列をリセット',
    columnsResizeHint: 'ドラッグで列幅を調整（ダブルクリックで戻す）',
    emptyTrafficTitle: '条件に一致する通信記録がありません',
    emptyTrafficHint: 'ブラウザや端末のプロキシを 127.0.0.1:8888 に設定するか、条件を緩和してください。',
    selectRecordHint: 'レコードを選択するとヘッダー・デコード済みボディ・ストリーム・変更履歴を確認できます。',
    tabOverview: '概要',
    tabHeaders: 'ヘッダー',
    tabBody: 'ボディ',
    tabStream: 'ストリーム',
    tabMutations: '変更',
    actionMockFromResponse: '応答からモック作成',
    actionResend: '再送信',
    actionArchive: 'アーカイブ',
    actionUnarchive: '復元',
    actionDelete: '削除',
    revealSecret: 'クリックしてシークレットを表示',
    hideSecret: 'シークレットを隠す',
    requestHeaders: 'リクエストヘッダー',
    responseHeaders: 'レスポンスヘッダー',
    requestBody: 'リクエストボディ',
    responseBody: 'レスポンスボディ',
    bodyDecodedProtobuf: 'Protobuf デコード（スキーマ不要）',
    bodyDecodedBase64: 'Base64 デコード',
    bodyRaw: '生データ',
    bodyRejsonLabel: 'ReJSON 再帰デコード',
    bodyReencodeMockHint: 'Mock保存時は元のエンコード形式で送信',
    bodyFormat: '整形',
    bodyRevert: '元に戻す',
    bodyWrap: '折り返し',
    bodyLineNumbers: '行番号',
    bodyExpandAll: 'すべて展開',
    bodyCollapseAll: 'すべて折畳',
    bodyVimMode: 'Vim モード',
    vimCommandPlaceholder: 'コマンド：sim | archive | unarchive | chat | mock | stream | group | clear | #番号',
    vimSearchPlaceholder: '本文を検索（Enter で移動、n/N 次／前）',
    vimGlobalHint: 'j/k 移動 · gg/G 先頭/末尾 · / 検索 · : コマンド · Esc NORMAL',
    bodySaveToMock: 'ワンクリック Mock 追加',
    bodySavedToMock: 'Mock 追加済み',
    bodyCopy: 'コピー',
    bodyCopied: 'コピー済み',
    bodyInvalidJson: '無効な JSON：',
    timingWaiting: '待機 (TTFB)',
    timingDownloading: '受信',
    timingTotal: '合計',
    noMutations: 'proxybro による変更はありません。',
    noBody: 'ボディなし',
    streamInjectPlaceholder: '送信するストリームメッセージを入力…',
    streamSendToClient: 'クライアントへ送信',
    streamSendToServer: 'サーバーへ送信',
    streamCloseReset: 'TCP リセット切断',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: 'ヘッダー・ストリームルール',
    dialogRulesDesc: 'スキーム別リクエストヘッダールールと WebSocket / SSE ストリームルールを管理します。',
    dialogSettingsTitle: '設定',
    dialogSettingsDesc: 'プロキシ接続、複数サーバー、MCP 接続、外観・レイアウト、Passkey セキュリティを設定します。',
    dialogMockTitle: 'モック／転送ルール',
    dialogMockDesc: 'モック応答、forwardTo リライト転送、またはブロックルールを作成・編集します。',
    editMock: 'モックを編集',
    updateMock: 'モックを更新',
    saveAsNewMock: '新規として追加',
    newMock: '新規モック',
    tabMocks: 'モック／転送',
    tabHeaderRules: 'ヘッダー',
    tabStreamRules: 'ストリーム',
    tabSecurity: 'セキュリティ / Passkey',
    tabAppearance: '外観とレイアウト',
    tabSettings: '接続設定',
    themePresetLabel: 'テーマスタイル',
    themePresetDefault: 'proxybro デフォルト',
    themePresetMacosStudio: 'macOS スタジオ（Proxyman風）',
    themePresetMidnight: 'ミッドナイト',
    themePresetPaper: 'ウォームペーパー',
    syntaxThemeLabel: 'シンタックス配色',
    layoutSectionTitle: 'ペイン配置と表示',
    inspectorPositionLabel: '詳細ペインの位置',
    positionRight: '右',
    positionBottom: '下',
    positionLeft: '左',
    toggleSidebarLabel: 'サイドバー',
    toggleInspectorLabel: '詳細ペイン',
    foldLayoutLabel: 'タブレット・折りたたみ姿勢 (Duo / Fold)',
    foldLayoutHint: 'スマホ、タブレット縦/横分割、左右デュアル（ブック）、上下折りたたみ（テーブルトップ）を自動検出し、手動切替も可能です。',
    foldLayoutAuto: '自動検出',
    foldLayoutBook: 'ブック (左|右)',
    foldLayoutTabletop: 'テーブルトップ (上/下)',
    foldLayoutTabletSplit: 'タブレット分割',
    postureLabelPhone: 'スマホ',
    postureLabelTabletPortrait: 'タブレット縦',
    postureLabelTabletLandscape: 'タブレット横',
    postureLabelFoldBook: 'ブック折りたたみ',
    postureLabelFoldTabletop: '上下折りたたみ',
    postureLabelDesktop: 'デスクトップ',
    workspaceModeTraffic: 'トラフィック',
    workspaceModeWorkbench: 'API ワークベンチ',
    actionOpenInWorkbench: 'ワークベンチで開く',
    workbenchEnvs: '環境変数',
    workbenchNoEnv: '環境なし',
    workbenchEditEnv: '環境を編集',
    workbenchNewEnv: '新規環境',
    workbenchCollections: 'コレクション',
    workbenchImport: 'インポート',
    workbenchImportPlaceholder: 'Postman v2.1 JSON / OpenAPI 3.x JSON / cURL を貼り付け…',
    workbenchImportAction: 'インポート実行',
    workbenchNewCollectionPlaceholder: '新しいコレクション名…',
    workbenchEmptyCollections: 'コレクションがありません。捕捉済みリクエストから開くか Postman / OpenAPI / cURL を取り込んでください。',
    workbenchRunCollection: 'コレクション一括実行',
    workbenchViaProxy: 'Proxy 経由',
    workbenchSend: '送信',
    workbenchSending: '送信中…',
    workbenchSaved: '保存済み',
    workbenchAiSkills: 'AI スキル',
    workbenchAiApply: '提案を適用',
    workbenchAiApplied: 'AI 提案を適用しました',
    workbenchAssertions: 'テスト',
    workbenchExtractors: '変数抽出',
    workbenchAddAssertion: 'アサーション追加',
    workbenchAddExtractor: '抽出ルール追加',
    workbenchEmptyResponse: 'URL を入力するか捕捉リクエストを開いて「送信」を押すと応答とテスト結果が表示されます。',
    workbenchParams: 'クエリ',
    actionEditResend: '編集して再送信',
    resendEditorTitle: 'リクエストを編集して再送信（URL / Query / Headers / Body）',
    resendQueryParams: 'クエリパラメータ',
    resendAddQuery: 'クエリ追加',
    resendAddHeader: 'ヘッダー追加',
    resendSendEdited: '編集したリクエストを送信',
    toggleTimelineLabel: 'タイムライン',
    groupingSectionTitle: 'グループ化キー設定',
    streamGroupKeyLabel: 'ストリームイベントのグループキー',
    streamGroupModeAuto: '自動検出（イベント + 構造キー）',
    streamGroupModeEventOnly: 'イベント名 / opcode のみ',
    streamGroupModeJsonFields: 'カスタム JSON フィールド指定',
    streamGroupModeExact: 'ペイロード完全一致',
    streamGroupFieldsLabel: 'JSON フィールド（カンマ区切り 例: type, symbol, data.step）',
    restGroupKeyLabel: 'REST リクエストのグループキー（任意）',
    restGroupModeDefault: 'デフォルト（端末 + メソッド + パス + クエリ + 状態）',
    restGroupModeEndpointStatus: 'エンドポイント + ステータス（クエリ無視）',
    restGroupModeEndpoint: 'エンドポイントのみ（状態無視）',
    restGroupModeHost: 'ホスト単位で統合',
    addMock: 'モック／転送を追加',
    addHeaderRule: 'ヘッダールールを追加',
    addStreamRule: 'ストリームルールを追加',
    fieldName: 'ルール名',
    fieldMethod: 'メソッド',
    fieldPattern: 'URL パターン（* 1セグメント、** 任意）',
    fieldAction: 'アクション',
    fieldStatus: 'ステータス',
    fieldBody: 'レスポンスボディ',
    fieldDelay: '遅延 (ms)',
    fieldForwardTo: '転送先 (forwardTo)',
    fieldClients: '適用クライアント',
    mockScopeSelected: '選択したクライアントのみ',
    mockClientAddPlaceholder: 'クライアント ID を追加（例: lan:192.168.1.42）',
    mockClientAddBtn: '追加',
    mockNoClientsSelected: '「選択したクライアントのみ」では1件以上選択してください（全体への暗黙拡大を拒否）。',
    fieldHeaderName: 'ヘッダー名',
    fieldHeaderValue: 'ヘッダー値',
    fieldOperation: '操作',
    fieldMatch: '一致文字列',
    fieldReplacement: '置換文字列',
    save: '保存',
    cancel: 'キャンセル',
    hits: 'ヒット',
    proxyUrlLabel: 'ローカル／LAN proxybro URL',
    defaultProxyPortLabel: 'デフォルトプロキシポート',
    apiKeyLabel: 'API キー（タブメモリのみ保持、ストレージ保存なし）',
    apiKeyMemoryHint: 'ホスト版リンクの #key= は直ちにアドレスバーから消去されます。',
    caDownload: 'Root CA 証明書をダウンロード (.pem)',
    networkProfileLabel: '低速ネットワーク',
    networkProfileNone: '制限なし',
    networkProfileCustomAdd: 'カスタム速度を適用',
    networkProfileLatency: '遅延 (ms)',
    networkProfileDownKbps: '下り (KB/s)',
    networkProfileUpKbps: '上り (KB/s)',
    multiServersTitle: '複数 Proxy Server 接続',
    multiServersHint: '複数の proxybro サーバーへ同時接続してトラフィックを集約したり、主接続先を切り替えられます（キーはメモリ内のみ保持）。',
    multiServerAddBtn: 'サーバー追加',
    multiServerNamePlaceholder: '名前（例：QA端末）',
    multiServerUrlPlaceholder: 'http://192.168.1.50:8888',
    multiServerPrimary: 'プライマリ',
    multiServerSetPrimary: '主接続にする',
    multiServerOnline: 'オンライン',
    multiServerOffline: 'オフライン',
    failoverRelayTitle: 'リクエスト失敗時の他 Proxy Server への Relay',
    failoverRelayDesc: '上流へのリクエスト失敗時に、有効化された別プロキシサーバーへ自動リレーします。',
    failoverRelayEnable: '失敗時の自動 Relay を有効化',
    failoverRelayOnError: 'ネットワーク／接続エラー時に Relay',
    failoverRelayOn5xx: '上流 5xx 応答時に Relay',
    failoverRelayAddTarget: 'Relay 先を追加',
    failoverRelayEmpty: 'Relay 先のピアプロキシはまだ登録されていません。',
    mcpDirectTitle: 'MCP で AI エージェントへ直接接続（CLI / Skill インストール不要）',
    mcpDirectDesc: 'serve 起動中であれば下記の mcp add コマンドだけで AI から通信確認・モック作成・記録一時停止が可能です（読み取り専用は /app/mcp）。',
    mcpDirectCopyCmd: 'コピー',
    validationErrorPrefix: '検証エラー：',
    chatTitle: 'proxybro AI アシスタント',
    chatSessionMarker: 'proxybro MCP チャット（通信一覧全体）',
    chatScopeList: '表示中一覧',
    chatMentionSelected: '選択項目を @ 参照',
    chatQuickSummary: '一覧サマリー',
    chatWelcome: 'デフォルトでは現在の通信一覧全体を対象に会話します。特定の通信について尋ねる場合は @#2 のように番号で @ 参照するか、下のチップをクリックしてください。',
    chatYou: 'あなた',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: '一覧全体について質問、または @#2 のように特定レコードを @ 参照して質問…',
    chatSend: '送信',
    chatQuickFailures: 'エラー',
    chatQuickSlowest: '最遅',
    chatQuickChanges: '変更履歴',
    chatQuickMocks: 'モック',
    chatMcpReply: 'ローカルプロキシは /mcp と /app/mcp を提供し、静的ドキュメントにも MCP Page があります。下からワンクリックで追加できます。',
    chatAddMcpCta: 'local ai-proxy へワンクリック追加',
    chatViewFocused: 'メイン画面の絞り込みを同期しました。',
    chatSelectRecordFirst: '@#2 のように番号で対象を指定してモック作成を依頼してください。',
    chatMockCreated: 'モックルールを作成しました',
    chatMatchesSuffix: '件一致しました（フィルタ適用済み）。',
    pairRemoteButton: '相互 Passkey ペアリング',
    hostPairTitle: 'リモート端末のペアリング承認（ホスト Passkey）',
    hostPairDesc: 'リモート端末に表示された 6 桁のコードを確認し、ホストの Passkey で承認してください。',
    hostPairApprovePasskey: 'ホスト Passkey で承認',
    hostPairApprove: '承認する',
    remotePairTitle: '相互 Passkey 認証',
    remotePairDesc: 'loopback 以外の接続にはホストとこの端末の双方で Passkey 認証が必要です。',
    remotePairStart: '新規端末を登録（相互 Passkey）',
    remotePairReconnect: '登録済み Passkey で再接続',
    remotePairReconnectHint: 'すでに登録済みの端末は、この端末の Passkey 認証のみで再接続できます（ホスト承認不要）。',
    remotePairVerifyClient: 'この端末の Passkey を認証',
    pairDeviceLabel: '端末名',
    pairCodeLabel: '6 桁の確認コード',
    pairHostStatus: 'ホスト Passkey',
    pairOpenHostHint: 'プロキシホスト側でローカル App を開いて承認してください：',
    pairClientStatus: 'この端末 Passkey',
    pairVerified: '認証済み',
    pairWaiting: '待機中',
    pairReject: '拒否',
    writePasskeyTitle: '書き込み操作の Passkey 再認証',
    writePasskeyDesc: 'リモート端末からの書き込みには、都度 Passkey の確認が必要です。',
    writePasskeyConfirm: 'Passkey で書き込みを許可',
    hostWritePasskeyTitle: 'localhost 書き込み初回 Passkey 認証',
    hostWritePasskeyDesc: 'localhost の閲覧は認証不要です。初回書き込み時のみホスト Passkey を 1 回認証するとセッション中は再確認不要です。',
    hostWritePasskeyConfirm: 'ホスト Passkey を 1 回認証',
    securityLoopbackOnlyBanner: '通常のデバッグ書き込みは追加認証不要です。セキュリティ管理の書き込みのみ Passkey 認証が必要です（localhost はホスト Passkey、非 localhost は相互 Passkey）。',
    securityRequireRemoteAuth: 'loopback 以外の接続に認証を必須化',
    securityRequireMutualPasskey: 'ホスト＋クライアント相互 Passkey ペアリングを必須化',
    securityRequireWritePasskey: '（任意厳格）リモートの通常書き込みでも端末 Passkey を必須化',
    securityRequireLoopbackWritePasskey: '（任意厳格）localhost の通常書き込みでもホスト Passkey を必須化',
    securityWriteGraceSeconds: '書き込み Passkey 猶予秒数（0 = 毎回認証）',
    securitySessionTtlMinutes: 'ペアリング済みセッション有効期限（分）',
    securityPairedSessions: 'ペアリング済みリモート端末',
    securityNoSessions: 'アクティブなリモートセッションはありません。',
    securityRevoke: '失効'
  },
  ko: {
    appName: 'proxybro',
    connected: '연결됨',
    previewMode: '탐색 모드',
    browseModeHint: '프록시 미연결 상태의 오프라인 탐색 모드입니다. 모의 트래픽으로 그룹화·ReJSON·Mock을 자유롭게 테스트하세요.',
    reconnect: '프록시 연결',
    filterPlaceholder: '필터: 검색어, *, -제외, body:단어 (/ 키로 이동)',
    copyLink: '링크 복사',
    copiedLink: '복사됨',
    simulateTraffic: '모의 트래픽',
    simulatingTraffic: '전송 중…',
    recordingPause: '수집 일시정지',
    recordingPaused: '일시정지됨',
    recordingResume: '수집 재개',
    rulesAndSettings: '설정',
    languageLabel: '언어',
    themeToggle: '라이트/다크 전환',
    showArchived: '보관함',
    archiveCurrentList: '보관',
    jumpToSelected: '선택 항목으로',
    archiveSelected: '선택 항목 보관',
    archiveRange: '선택 범위 보관',
    unarchiveAll: '보관 해제',
    deleteArchivedAll: '보관함 삭제',
    toggleStreamItemsHint: '스트림 메시지를 트래픽 목록에 시간순으로 펼쳐 함께 표시 (클릭하여 해제)',
    toggleGroupItemsHint: '연속된 동일 요청 또는 스트림 메시지 묶기 (클릭하여 해제)',
    groupExpandLabel: '그룹 펼치기',
    groupCollapseLabel: '그룹 접기',
    streamFrameSelected: '선택된 스트림 메시지',
    streamShowAllFrames: '전체 보기',
    timelineZoomIn: '타임라인 확대',
    timelineZoomOut: '타임라인 축소',
    timelineZoomReset: '배율 초기화 (1×)',
    timelineZoomToSelection: '선택 범위로 확대',
    timelineTrackHosts: '호스트 트랙',
    timelineTrackClients: '클라이언트 트랙',
    paneSidebar: '범위',
    paneTraffic: '트래픽',
    paneInspector: '검사',
    paneAiChat: 'AI 채팅',
    sectionClients: '클라이언트',
    sectionHosts: '호스트',
    sectionStreams: '활성 스트림',
    sectionMocks: 'Mock / 포워드',
    sectionHeaders: '헤더 규칙',
    sectionStreamRules: '스트림 규칙',
    allClients: '모든 클라이언트',
    allHosts: '모든 호스트',
    clearFilters: '초기화',
    timelineTitle: '타임라인 워터폴',
    timelineClearRange: '구간 초기화',
    timelineDragHint: '드래그하여 시간 범위 필터링',
    timelineVisibleFrame: '현재 표시 범위',
    colStatus: '상태',
    colMethod: '메서드',
    colPath: '경로',
    colHost: '호스트',
    colUrl: 'URL',
    colClient: '출처',
    colChanges: '변경',
    colWaterfall: '워터폴',
    colTime: '시간',
    colSeq: '#',
    columnsCustomize: '열 편집',
    columnsReset: '열 초기화',
    columnsResizeHint: '드래그하여 열 너비 조정 (더블 클릭으로 초기화)',
    emptyTrafficTitle: '현재 필터와 일치하는 트래픽이 없습니다',
    emptyTrafficHint: '브라우저·모바일·CLI 프록시를 127.0.0.1:8888로 지정하거나 필터를 완화해 보세요.',
    selectRecordHint: '트래픽을 선택해 헤더, 디코딩된 본문, 스트림 메시지, 변경 내역을 확인하세요.',
    tabOverview: '개요',
    tabHeaders: '헤더',
    tabBody: '본문',
    tabStream: '스트림',
    tabMutations: '변경',
    actionMockFromResponse: '응답으로 Mock 생성',
    actionResend: '재전송',
    actionArchive: '보관',
    actionUnarchive: '보관 해제',
    actionDelete: '삭제',
    revealSecret: '클릭하여 민감 정보 보기',
    hideSecret: '민감 정보 숨기기',
    requestHeaders: '요청 헤더',
    responseHeaders: '응답 헤더',
    requestBody: '요청 본문',
    responseBody: '응답 본문',
    bodyDecodedProtobuf: 'Protobuf 디코딩 (스키마 불필요)',
    bodyDecodedBase64: 'Base64 디코딩',
    bodyRaw: '원본 데이터',
    bodyRejsonLabel: 'ReJSON 재귀 디코딩',
    bodyReencodeMockHint: 'Mock 저장 시 원래 인코딩 형식으로 전송',
    bodyFormat: '정렬',
    bodyRevert: '되돌리기',
    bodyWrap: '줄 바꿈',
    bodyLineNumbers: '줄 번호',
    bodyExpandAll: '모두 펼치기',
    bodyCollapseAll: '모두 접기',
    bodyVimMode: 'Vim 모드',
    vimCommandPlaceholder: '명령: sim | archive | unarchive | chat | mock | stream | group | clear | #번호',
    vimSearchPlaceholder: '본문 검색 (Enter 이동, n/N 다음/이전)',
    vimGlobalHint: 'j/k 이동 · gg/G 처음/끝 · / 검색 · : 명령 · Esc NORMAL',
    bodySaveToMock: '원클릭 Mock 추가',
    bodySavedToMock: 'Mock 추가됨',
    bodyCopy: '복사',
    bodyCopied: '복사됨',
    bodyInvalidJson: '잘못된 JSON: ',
    timingWaiting: '대기 (TTFB)',
    timingDownloading: '다운로드',
    timingTotal: '합계',
    noMutations: 'proxybro가 변경한 항목이 없습니다.',
    noBody: '본문 없음',
    streamInjectPlaceholder: '스트림으로 전송할 메시지 입력…',
    streamSendToClient: '클라이언트로 전송',
    streamSendToServer: '서버로 전송',
    streamCloseReset: 'TCP 리셋 종료',
    streamCloseWs: 'WS Close (1012)',
    dialogRulesTitle: '헤더 및 스트림 규칙',
    dialogRulesDesc: '프로토콜별 요청 헤더 규칙과 WebSocket/SSE 스트림 규칙을 관리합니다.',
    dialogSettingsTitle: '설정',
    dialogSettingsDesc: '프록시 연결, 다중 서버 릴레이, MCP 연결, 외관·레이아웃 및 Passkey 보안을 설정합니다.',
    dialogMockTitle: 'Mock / 리라이트 규칙',
    dialogMockDesc: 'Mock 응답, forwardTo 리라이트 전달 또는 차단 규칙을 생성·편집합니다.',
    editMock: 'Mock 편집',
    updateMock: 'Mock 업데이트',
    saveAsNewMock: '새 Mock으로 추가',
    newMock: '새 Mock',
    tabMocks: 'Mock / 포워드',
    tabHeaderRules: '헤더 규칙',
    tabStreamRules: '스트림 규칙',
    tabSecurity: '보안 및 Passkey',
    tabAppearance: '외관 및 레이아웃',
    tabSettings: '연결 설정',
    themePresetLabel: '테마 스타일',
    themePresetDefault: 'proxybro 기본',
    themePresetMacosStudio: 'macOS 스튜디오 (Proxyman 스타일)',
    themePresetMidnight: '미드나잇 인디고',
    themePresetPaper: '웜 페이퍼',
    syntaxThemeLabel: '구문 강조 스타일',
    layoutSectionTitle: '패널 레이아웃 및 표시',
    inspectorPositionLabel: '상세 패널 위치',
    positionRight: '오른쪽',
    positionBottom: '아래',
    positionLeft: '왼쪽',
    toggleSidebarLabel: '사이드바',
    toggleInspectorLabel: '상세 패널',
    foldLayoutLabel: '태블릿 및 폴더블 자세 (Duo / Fold)',
    foldLayoutHint: '폰, 태블릿 세로/가로 분할, 좌우 듀얼(북), 상하 폴드(테이블탑) 자세를 자동 감지하며 수동 전환도 지원합니다.',
    foldLayoutAuto: '자동 감지',
    foldLayoutBook: '북 모드 (좌|우)',
    foldLayoutTabletop: '테이블탑 (상/하)',
    foldLayoutTabletSplit: '태블릿 분할',
    postureLabelPhone: '모바일',
    postureLabelTabletPortrait: '태블릿 세로',
    postureLabelTabletLandscape: '태블릿 가로',
    postureLabelFoldBook: '북 폴드',
    postureLabelFoldTabletop: '상하 폴드',
    postureLabelDesktop: '데스크톱',
    workspaceModeTraffic: '트래픽',
    workspaceModeWorkbench: 'API 워크벤치',
    actionOpenInWorkbench: '워크벤치에서 열기',
    workbenchEnvs: '환경 변수',
    workbenchNoEnv: '환경 없음',
    workbenchEditEnv: '환경 편집',
    workbenchNewEnv: '새 환경',
    workbenchCollections: '컬렉션',
    workbenchImport: '가져오기',
    workbenchImportPlaceholder: 'Postman v2.1 JSON, OpenAPI 3.x JSON 또는 cURL 명령 붙여넣기…',
    workbenchImportAction: '컬렉션 가져오기',
    workbenchNewCollectionPlaceholder: '새 컬렉션 이름…',
    workbenchEmptyCollections: '컬렉션이 없습니다. 캡처된 요청을 워크벤치에서 열거나 Postman / OpenAPI / cURL을 가져오세요.',
    workbenchRunCollection: '컬렉션 전체 실행',
    workbenchViaProxy: 'Proxy 경유',
    workbenchSend: '전송',
    workbenchSending: '전송 중…',
    workbenchSaved: '저장됨',
    workbenchAiSkills: 'AI 스킬',
    workbenchAiApply: '제안 적용',
    workbenchAiApplied: 'AI 제안을 적용했습니다',
    workbenchAssertions: '테스트',
    workbenchExtractors: '변수 추출',
    workbenchAddAssertion: '검증 추가',
    workbenchAddExtractor: '추출기 추가',
    workbenchEmptyResponse: 'URL을 입력하거나 캡처된 요청을 연 뒤 전송을 누르면 응답과 테스트 결과가 표시됩니다.',
    workbenchParams: '쿼리',
    actionEditResend: '편집 후 재전송',
    resendEditorTitle: '요청 편집 후 재전송 (URL / Query / Headers / Body)',
    resendQueryParams: '쿼리 파라미터',
    resendAddQuery: '쿼리 추가',
    resendAddHeader: '헤더 추가',
    resendSendEdited: '수정된 요청 전송',
    toggleTimelineLabel: '타임라인',
    groupingSectionTitle: '그룹화 키 설정',
    streamGroupKeyLabel: '스트림 이벤트 그룹 키',
    streamGroupModeAuto: '자동 감지 (이벤트 + 구조 키)',
    streamGroupModeEventOnly: '이벤트 이름 / opcode만',
    streamGroupModeJsonFields: '사용자 지정 JSON 필드 경로',
    streamGroupModeExact: '페이로드 완전 일치',
    streamGroupFieldsLabel: 'JSON 필드 경로 (쉼표 구분, 예: type, symbol, data.step)',
    restGroupKeyLabel: 'REST 요청 그룹 키 (선택)',
    restGroupModeDefault: '기본 (클라이언트 + 메서드 + 경로 + 쿼리 + 상태)',
    restGroupModeEndpointStatus: '엔드포인트 + 상태 코드 (쿼리 무시)',
    restGroupModeEndpoint: '엔드포인트만 (상태 무시)',
    restGroupModeHost: '호스트별 통합',
    addMock: 'Mock / 포워드 추가',
    addHeaderRule: '헤더 규칙 추가',
    addStreamRule: '스트림 규칙 추가',
    fieldName: '규칙 이름',
    fieldMethod: '메서드',
    fieldPattern: 'URL 패턴 (* 한 세그먼트, ** 전체)',
    fieldAction: '동작',
    fieldStatus: '상태 코드',
    fieldBody: '응답 본문',
    fieldDelay: '지연 (ms)',
    fieldForwardTo: '포워드 대상 (forwardTo)',
    fieldClients: '적용 클라이언트',
    mockScopeSelected: '선택한 클라이언트만',
    mockClientAddPlaceholder: '클라이언트 ID 추가 (예: lan:192.168.1.42)',
    mockClientAddBtn: '추가',
    mockNoClientsSelected: '"선택한 클라이언트만" 모드에서는 최소 1개의 클라이언트를 선택해야 합니다.',
    fieldHeaderName: '헤더 이름',
    fieldHeaderValue: '헤더 값',
    fieldOperation: '작업',
    fieldMatch: '일치 문자열',
    fieldReplacement: '치환 문자열',
    save: '저장',
    cancel: '취소',
    hits: '적중',
    proxyUrlLabel: '로컬/LAN proxybro 주소',
    defaultProxyPortLabel: '기본 프록시 포트',
    apiKeyLabel: 'API 키 (탭 메모리에만 유지, 웹 스토리지 저장 금지)',
    apiKeyMemoryHint: '호스팅 링크의 #key= 값은 주소창에서 즉시 제거됩니다.',
    caDownload: 'Root CA 인증서 다운로드 (.pem)',
    networkProfileLabel: '느린 네트워크',
    networkProfileNone: '제한 없음',
    networkProfileCustomAdd: '사용자 지정 속도 적용',
    networkProfileLatency: '지연 (ms)',
    networkProfileDownKbps: '다운로드 (KB/s)',
    networkProfileUpKbps: '업로드 (KB/s)',
    multiServersTitle: '다중 Proxy Server 연결',
    multiServersHint: '여러 proxybro 서버에 동시에 연결해 트래픽을 통합하거나 기본 서버를 전환할 수 있습니다 (키는 메모리에만 유지).',
    multiServerAddBtn: '서버 추가',
    multiServerNamePlaceholder: '이름 (예: QA 장비)',
    multiServerUrlPlaceholder: 'http://192.168.1.50:8888',
    multiServerPrimary: '기본',
    multiServerSetPrimary: '기본으로 설정',
    multiServerOnline: '온라인',
    multiServerOffline: '오프라인',
    failoverRelayTitle: '요청 실패 시 다른 Proxy Server로 자동 Relay',
    failoverRelayDesc: '이 프록시 서버에서 업스트림 요청이 실패하면 아래 활성화된 피어 프록시 서버로 자동 릴레이합니다.',
    failoverRelayEnable: '요청 실패 시 자동 Relay 활성화',
    failoverRelayOnError: '네트워크 / 연결 오류 시 Relay',
    failoverRelayOn5xx: '업스트림 5xx 응답 시 Relay',
    failoverRelayAddTarget: 'Relay 대상 추가',
    failoverRelayEmpty: '설정된 Relay 피어 프록시 서버가 없습니다.',
    mcpDirectTitle: 'MCP로 AI 에이전트 바로 연결 (CLI / Skill 설치 불필요)',
    mcpDirectDesc: 'serve 모드가 실행 중이면 아래 mcp add 명령만으로 AI가 트래픽 조회·Mock 생성·수집 일시정지를 바로 수행할 수 있습니다 (읽기 전용: /app/mcp).',
    mcpDirectCopyCmd: '복사',
    validationErrorPrefix: '검증 거부: ',
    chatTitle: 'proxybro AI 어시스턴트',
    chatSessionMarker: 'proxybro MCP 채팅 (전체 트래픽 목록)',
    chatScopeList: '현재 목록',
    chatMentionSelected: '선택 항목 @ 언급',
    chatQuickSummary: '목록 요약',
    chatWelcome: '기본적으로 현재 트래픽 목록 전체를 대상으로 대화합니다. 특정 요청만 콕 집어 질문하려면 @#2처럼 번호를 언급하거나 아래 칩을 눌러 @ 추가하세요.',
    chatYou: '나',
    chatAssistant: 'proxybro AI',
    chatPlaceholder: '전체 목록에 대해 질문하거나 @#2처럼 특정 번호를 언급해 질문·Mock 생성…',
    chatSend: '전송',
    chatQuickFailures: '실패',
    chatQuickSlowest: '최저속',
    chatQuickChanges: '변경 내역',
    chatQuickMocks: 'Mock',
    chatMcpReply: '로컬 프록시는 /mcp 및 /app/mcp를 제공하며 정적 문서 MCP Page도 아래 버튼으로 원클릭 등록할 수 있습니다.',
    chatAddMcpCta: 'local ai-proxy에 원클릭 추가',
    chatViewFocused: '메인 화면 필터를 동기화했습니다.',
    chatSelectRecordFirst: '@#2처럼 번호를 언급해 Mock 대상을 지정해 주세요.',
    chatMockCreated: 'Mock 규칙을 생성했습니다',
    chatMatchesSuffix: '건 일치 (필터 적용됨).',
    pairRemoteButton: '상호 Passkey 페어링',
    hostPairTitle: '원격 기기 연결 승인 (호스트 Passkey)',
    hostPairDesc: '원격 기기의 6자리 코드를 확인하고 호스트 Passkey로 승인하세요.',
    hostPairApprovePasskey: '호스트 Passkey 인증 및 승인',
    hostPairApprove: '승인',
    remotePairTitle: '상호 Passkey 인증',
    remotePairDesc: 'loopback 외부 연결은 호스트와 이 기기 양쪽 모두 Passkey 상호 인증이 필요합니다.',
    remotePairStart: '새 기기 등록 (양방향 Passkey)',
    remotePairReconnect: '등록된 기기 Passkey로 바로 재연결',
    remotePairReconnectHint: '이미 등록된 기기는 호스트 재승인 없이 기기 Passkey 1회 인증만으로 다시 연결할 수 있습니다.',
    remotePairVerifyClient: '이 기기 Passkey 인증',
    pairDeviceLabel: '기기 이름',
    pairCodeLabel: '6자리 확인 코드',
    pairHostStatus: '호스트 Passkey',
    pairOpenHostHint: '프록시 호스트에서 로컬 App을 열어 승인하세요:',
    pairClientStatus: '이 기기 Passkey',
    pairVerified: '인증 완료',
    pairWaiting: '대기 중',
    pairReject: '거부',
    writePasskeyTitle: '쓰기 작업 Passkey 재인증',
    writePasskeyDesc: '원격 기기에서 데이터를 수정하려면 기기 Passkey로 다시 확인해야 합니다.',
    writePasskeyConfirm: 'Passkey로 쓰기 승인',
    hostWritePasskeyTitle: 'localhost 쓰기 1회 Passkey 인증',
    hostWritePasskeyDesc: 'localhost 읽기는 인증이 필요 없으며, 첫 쓰기 작업 시 호스트 Passkey를 1회 인증하면 세션 동안 유지됩니다.',
    hostWritePasskeyConfirm: '호스트 Passkey 1회 인증',
    securityLoopbackOnlyBanner: '일반 디버깅 쓰기(Mock·헤더·속도 제한 등)는 추가 인증이 필요 없으며, 보안 관리 쓰기 작업에만 Passkey 인증이 필요합니다(localhost: 호스트 Passkey, 원격: 양방향 Passkey).',
    securityRequireRemoteAuth: 'loopback 외 모든 원격 연결에 인증 필수',
    securityRequireMutualPasskey: '호스트 + 클라이언트 상호 Passkey 페어링 필수',
    securityRequireWritePasskey: '(선택 엄격 모드) 원격 일반 쓰기에도 기기 Passkey 인증 필수',
    securityRequireLoopbackWritePasskey: '(선택 엄격 모드) localhost 일반 쓰기에도 호스트 Passkey 인증 필수',
    securityWriteGraceSeconds: '쓰기 Passkey 유예 시간(초, 0 = 매 쓰기마다 인증)',
    securitySessionTtlMinutes: '페어링 세션 유효 시간(분)',
    securityPairedSessions: '페어링된 원격 기기',
    securityNoSessions: '활성 원격 세션이 없습니다.',
    securityRevoke: '해제'
  }
};
