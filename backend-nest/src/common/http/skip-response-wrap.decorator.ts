import { SetMetadata } from '@nestjs/common';

/** 保存“跳过统一响应包装”元数据的键。 */
export const SKIP_RESPONSE_WRAP = 'skipResponseWrap';

/**
 * 跳过 ResponseInterceptor 的 JSON 包装。
 *
 * 普通接口不需要使用。只有 SSE、文件下载、代理流等由底层 Response 自行控制输出的
 * 接口才需要标注，避免被包装成普通 JSON 或破坏流式响应。
 */
export const SkipResponseWrap = () => SetMetadata(SKIP_RESPONSE_WRAP, true);
