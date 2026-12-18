import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAiCompatibleProvider } from '../../src/platform/inference/openai-compatible';

/**
 * Hành vi riêng của endpoint ngoài theo model thinking (Gemini …):
 * gửi/hạ `reasoning_effort` và nhận diện hết token khi content không rỗng.
 */

function completion(content: string, finishReason = 'stop'): Response {
  return new Response(
    JSON.stringify({
      model: 'gemini-test',
      choices: [{ message: { content }, finish_reason: finishReason }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function provider(options: Partial<ConstructorParameters<typeof OpenAiCompatibleProvider>[0]> = {}) {
  return new OpenAiCompatibleProvider({
    endpoint: 'https://example.test/v1/',
    model: 'gemini-test',
    timeoutMs: 1_000,
    ...options,
  });
}

const request = { system: 'system', user: 'user', maxTokens: 100, temperature: 0.1 };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenAiCompatibleProvider — tham số model thinking', () => {
  it('hết token với content KHÔNG rỗng: ném lỗi chuyên biệt thay vì để parse fail', async () => {
    // JSON bị cắt giữa chừng — pipeline nếu retry với cùng budget sẽ thất bại
    // lần nữa và đốt thêm quota; provider phải chặn ngay từ đầu.
    const fetchMock = vi.fn().mockResolvedValue(completion('{"events":[{"ti', 'length'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(provider().run(request)).rejects.toMatchObject({
      kind: 'invalid-response',
      message: expect.stringContaining('hết token'),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gửi reasoning_effort theo cài đặt (mặc định low, ghi đè được)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(completion('{"events":[]}'));
    vi.stubGlobal('fetch', fetchMock);
    await provider().run(request);
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(body.reasoning_effort).toBe('low');

    const overrideMock = vi.fn().mockResolvedValue(completion('{"events":[]}'));
    vi.stubGlobal('fetch', overrideMock);
    await provider({ reasoningEffort: 'none' }).run(request);
    const overrideBody = JSON.parse(String((overrideMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(overrideBody.reasoning_effort).toBe('none');
  });

  it('400 nhắc reasoning_effort: bỏ tham số một lần và giữ cho các lần sau', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('reasoning_effort is not supported', { status: 400 }))
      .mockImplementation(async () => completion('{"events":[]}'));
    vi.stubGlobal('fetch', fetchMock);

    const instance = provider();
    await expect(instance.run(request)).resolves.toMatchObject({ raw: '{"events":[]}' });
    await instance.run(request);

    // Lần chạy 1: post có reasoning_effort → 400 → post lại không có. Lần 2: không gửi nữa.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const first = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    const second = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body));
    const third = JSON.parse(String((fetchMock.mock.calls[2]?.[1] as RequestInit).body));
    expect(first.reasoning_effort).toBe('low');
    expect(second).not.toHaveProperty('reasoning_effort');
    expect(third).not.toHaveProperty('reasoning_effort');
  });
});
