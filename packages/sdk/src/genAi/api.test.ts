import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ResponseParseException } from '../exceptions/ResponseParseException.js'
import { mockFetchResponse } from '../utils/testUtils.js'
import { runTask } from './api.js'

const extracted = {
  isShow: true,
  title: 'Bluey S01',
  episode: 1,
  altTitles: [],
  episodeTitle: '',
}

describe('runTask', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('posts the task and returns its data', async () => {
    const fetchMock = mockFetchResponse({
      success: true,
      task: 'extractTitle',
      data: extracted,
    })

    const result = await runTask('extractTitle', '<title>Bluey</title>')

    expect(result).toEqual({ success: true, data: extracted })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/llm\/v2\/run$/)
    expect(JSON.parse(String(init?.body))).toEqual({
      task: 'extractTitle',
      input: '<title>Bluey</title>',
    })
  })

  it('fails when the data does not match the task output', async () => {
    mockFetchResponse({
      success: true,
      task: 'extractTitle',
      data: { title: 1 },
    })

    const result = await runTask('extractTitle', '<title>Bluey</title>')

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error).toBeInstanceOf(ResponseParseException)
    }
  })
})
