import { createHash, randomUUID } from 'crypto';

import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

const BASE_URL = 'https://tubemetrix.net';

type Operation =
	| 'comments'
	| 'communityComments'
	| 'liveChat'
	| 'transcript'
	| 'streamEarnings'
	| 'channelLatest'
	| 'balance';

interface OperationSpec {
	method: IHttpRequestMethods;
	path: string;
	rowsKey: string | null;
}

const OPERATIONS: Record<Operation, OperationSpec> = {
	comments: { method: 'POST', path: '/api/v1/comments', rowsKey: 'comments' },
	communityComments: {
		method: 'POST',
		path: '/api/v1/community-comments',
		rowsKey: 'comments',
	},
	liveChat: { method: 'POST', path: '/api/v1/live-chat', rowsKey: 'messages' },
	transcript: {
		method: 'POST',
		path: '/api/v1/transcript',
		rowsKey: 'segments',
	},
	streamEarnings: {
		method: 'POST',
		path: '/api/v1/stream-earnings',
		rowsKey: null,
	},
	channelLatest: {
		method: 'POST',
		path: '/api/v1/channel-latest',
		rowsKey: 'videos',
	},
	balance: { method: 'GET', path: '/api/v1/me', rowsKey: null },
};

function buildBody(ctx: IExecuteFunctions, operation: Operation, i: number): IDataObject {
	if (operation === 'channelLatest') {
		const channel = ctx.getNodeParameter('channel', i) as string;
		if (!channel || !String(channel).trim()) {
			throw new NodeOperationError(
				ctx.getNode(),
				'TubeMetrix: a YouTube channel @handle, URL or UC channel ID is required for this operation.',
				{ itemIndex: i },
			);
		}
		return {
			channel: String(channel).trim(),
			max_results: ctx.getNodeParameter('maxResults', i) as number,
			kind: ctx.getNodeParameter('kind', i) as string,
		};
	}
	const url = ctx.getNodeParameter('url', i) as string;
	if (!url || !String(url).trim()) {
		throw new NodeOperationError(
			ctx.getNode(),
			'TubeMetrix: a YouTube URL is required for this operation.',
			{ itemIndex: i },
		);
	}
	const body: IDataObject = { url: String(url).trim() };
	if (operation === 'comments' || operation === 'communityComments') {
		body.max_comments = ctx.getNodeParameter('maxComments', i) as number;
		body.include_replies = ctx.getNodeParameter('includeReplies', i) as boolean;
	}
	if (operation === 'liveChat') {
		body.max_messages = ctx.getNodeParameter('maxMessages', i) as number;
	}
	if (operation === 'transcript') {
		const language = ctx.getNodeParameter('language', i) as string;
		if (language) body.language = language;
		body.max_words = ctx.getNodeParameter('maxWords', i) as number;
	}
	if (operation === 'comments' || operation === 'communityComments' || operation === 'liveChat') {
		const token = ctx.getNodeParameter('continuationToken', i) as string;
		if (token) body.continuation_token = token;
	}
	return body;
}

function idempotencyKey(ctx: IExecuteFunctions, operation: Operation, i: number): string {
	try {
		const execId = typeof ctx.getExecutionId === 'function' ? ctx.getExecutionId() : '';
		if (execId) {
			return createHash('sha256')
				.update(execId + ':' + i + ':' + operation)
				.digest('hex')
				.slice(0, 48);
		}
	} catch {
		// fall through to a random key
	}
	return randomUUID();
}

interface TubeMetrixErrorShape {
	statusCode?: number;
	httpCode?: number;
	response?: { status?: number; data?: unknown };
	error?: unknown;
}

function friendlyError(
	ctx: IExecuteFunctions,
	error: unknown,
	operation: Operation,
	i: number,
): NodeApiError {
	const err = (error ?? {}) as TubeMetrixErrorShape;
	const status = err.statusCode || err.httpCode || (err.response && err.response.status);
	let detail = '';
	const data = (err.response && err.response.data) || err.error || null;
	if (data && typeof data === 'object') {
		const record = data as IDataObject;
		const raw = record.message || record.error || record.code || '';
		detail =
			typeof raw === 'string' ? raw : ((raw as IDataObject | undefined)?.message as string) || '';
	} else if (typeof data === 'string') {
		detail = data.slice(0, 300);
	}
	const hints: Record<number, string> = {
		401: 'Invalid or revoked API key. Create/check your key at https://tubemetrix.net/api (minimum 10,000 Points balance to create).',
		402: 'Not enough Points. Top up at https://tubemetrix.net/pricing — Points never expire.',
		404: 'Video/post/channel not found, private, or comments/chat unavailable. Empty/error results cost 0 Points.',
		429: 'Rate limit hit (10 requests/min per key). Wait a minute or slow the workflow down.',
	};
	const hint = status && hints[status] ? ' ' + hints[status] : '';
	const message = `TubeMetrix ${operation} failed${status ? ' (HTTP ' + status + ')' : ''}${
		detail ? ': ' + detail : ''
	}.${hint}`;
	return new NodeApiError(ctx.getNode(), error as never, {
		message,
		itemIndex: i,
	});
}

export class TubeMetrix implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'TubeMetrix',
		name: 'tubeMetrix',
		icon: { light: 'file:tubemetrix.svg', dark: 'file:tubemetrix.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description:
			'Fetch YouTube comments, Community Post comments, live chat replays, transcripts, stream earnings and channel latest videos/streams via TubeMetrix prepaid Points (1 credit = 100 points, charged by data returned, minimum 10 points per call, 0 on empty/error).',
		defaults: { name: 'TubeMetrix' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'tubeMetrixApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				default: 'comment',
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Channel', value: 'channel' },
					{ name: 'Comment', value: 'comment' },
					{ name: 'Live Chat', value: 'liveChat' },
					{ name: 'Transcript', value: 'transcript' },
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'comments',
				displayOptions: { show: { resource: ['comment'] } },
				options: [
					{
						name: 'Get Community Post Comments',
						value: 'communityComments',
						action: 'Get community post comments',
						description: 'Direct Community Post URL only · 1 point per 10 comments, min 10 points',
					},
					{
						name: 'Get Video / Shorts Comments',
						value: 'comments',
						action: 'Get video shorts comments',
						description:
							'Up to 1,000 comments with nested replies · 1 point per 10 comments, min 10 points',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'liveChat',
				displayOptions: { show: { resource: ['liveChat'] } },
				options: [
					{
						name: 'Get Live Chat Replay',
						value: 'liveChat',
						action: 'Get live chat replay',
						description:
							'Up to 3,000 messages incl. Super Chats & Jewels · 1 point per 30 messages, min 10 points.',
					},
					{
						name: 'Get Stream Earnings',
						value: 'streamEarnings',
						action: 'Get stream earnings',
						description: 'Super Chat / Membership / Jewels audit · 100 points per stream',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'transcript',
				displayOptions: { show: { resource: ['transcript'] } },
				options: [
					{
						name: 'Get Transcript',
						value: 'transcript',
						action: 'Get transcript',
						description: '1 point per 150 words, min 10 points · no captions = 0 points',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'channelLatest',
				displayOptions: { show: { resource: ['channel'] } },
				options: [
					{
						name: 'Get Latest Videos',
						value: 'channelLatest',
						action: 'Get latest videos',
						description:
							'Latest videos/streams, newest first, for channel monitoring · flat 10 points per check, empty/error = 0 points',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'balance',
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get Points Balance',
						value: 'balance',
						action: 'Get points balance',
						description: 'Free · points balance, key prefix and rate limits',
					},
				],
			},
			{
				displayName: 'YouTube URL',
				name: 'url',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://www.youtube.com/watch?v=VIDEO_ID',
				description:
					'Video, Shorts, live stream or Community Post URL (Community Post operation needs a direct /post/Ugk... URL).',
				displayOptions: { hide: { operation: ['balance', 'channelLatest'] } },
			},
			{
				displayName: 'Channel',
				name: 'channel',
				type: 'string',
				default: '',
				required: true,
				placeholder: '@YourChannelHandle',
				description:
					'YouTube channel @handle, channel URL, or UC channel ID to check for the latest videos/streams',
				displayOptions: { show: { operation: ['channelLatest'] } },
			},
			{
				displayName: 'Max Results',
				name: 'maxResults',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 50 },
				default: 10,
				description: 'Latest videos/streams to return, newest first (flat 10 points per check)',
				displayOptions: { show: { operation: ['channelLatest'] } },
			},
			{
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				default: 'all',
				description:
					'All: latest uploads. Streams: stream list only. Videos: uploads feed only. Type/status may be "unknown" when the source cannot tell.',
				displayOptions: { show: { operation: ['channelLatest'] } },
				options: [
					{ name: 'All', value: 'all' },
					{ name: 'Streams', value: 'streams' },
					{ name: 'Videos', value: 'videos' },
				],
			},
			{
				displayName: 'Max Comments',
				name: 'maxComments',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 1000 },
				default: 1000,
				description:
					'Comments per call (one chunk). Use the continuation token for the next chunk.',
				displayOptions: {
					show: { operation: ['comments', 'communityComments'] },
				},
			},
			{
				displayName: 'Include Replies',
				name: 'includeReplies',
				type: 'boolean',
				default: true,
				displayOptions: {
					show: { operation: ['comments', 'communityComments'] },
				},
			},
			{
				displayName: 'Max Messages',
				name: 'maxMessages',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 3000 },
				default: 3000,
				description:
					'Live chat messages per call (one chunk). Use the continuation token for the next chunk.',
				displayOptions: { show: { operation: ['liveChat'] } },
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: 'en',
				placeholder: 'en',
				description: 'Caption language code, e.g. en, hi. Leave empty for the default track.',
				displayOptions: { show: { operation: ['transcript'] } },
			},
			{
				displayName: 'Max Words',
				name: 'maxWords',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 15000,
				description:
					'Word cap so a long video cannot surprise-charge you (1 point per 150 words returned, minimum 10 points)',
				displayOptions: { show: { operation: ['transcript'] } },
			},
			{
				displayName: 'Continuation Token',
				name: 'continuationToken',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description:
					'Token from a previous call (has_more = true) to fetch the next chunk. Each chunk is charged by data returned (minimum 10 points).',
				displayOptions: {
					show: { operation: ['comments', 'communityComments', 'liveChat'] },
				},
			},
			{
				displayName: 'Output',
				name: 'output',
				type: 'options',
				default: 'single',
				options: [
					{ name: 'Single Item (Full Response)', value: 'single' },
					{
						name: 'One Item per Row',
						value: 'rows',
						description:
							'Split comments/messages/segments/videos into separate items (handy for Sheets/DB nodes)',
					},
				],
				displayOptions: {
					show: {
						operation: ['comments', 'communityComments', 'liveChat', 'transcript', 'channelLatest'],
					},
				},
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const operation = this.getNodeParameter('operation', i) as Operation;
			const spec = OPERATIONS[operation];
			try {
				const response = (await this.helpers.httpRequestWithAuthentication.call(
					this,
					'tubeMetrixApi',
					{
						method: spec.method,
						url: BASE_URL + spec.path,
						headers: {
							'Content-Type': 'application/json',
							// Deterministic per execution+item+operation: node retries in same execution cannot double-charge; new execution = new key.
							'Idempotency-Key': idempotencyKey(this, operation, i),
						},
						body: spec.method === 'POST' ? buildBody(this, operation, i) : undefined,
						json: true,
						timeout: 120000,
					},
				)) as IDataObject;
				const output = spec.rowsKey ? (this.getNodeParameter('output', i) as string) : 'single';

				if (output === 'rows' && spec.rowsKey && Array.isArray(response[spec.rowsKey])) {
					const rows = response[spec.rowsKey] as IDataObject[];
					for (const row of rows) {
						returnData.push({
							json: {
								...row,
								_points_deducted: response.points_deducted,
								_points_remaining: response.points_remaining,
								_points_balance: response.points_balance,
								_credits_deducted: response.credits_deducted,
								_credits_remaining: response.credits_remaining,
								_has_more: response.has_more,
								_continuation_token: response.continuation_token || null,
							},
							pairedItem: { item: i },
						});
					}
					if (rows.length === 0) {
						returnData.push({ json: response, pairedItem: { item: i } });
					}
				} else {
					returnData.push({ json: response, pairedItem: { item: i } });
				}
			} catch (error) {
				if (error instanceof NodeOperationError) {
					if (this.continueOnFail()) {
						returnData.push({
							json: { error: error.message },
							pairedItem: { item: i },
						});
						continue;
					}
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				const friendly = friendlyError(this, error, operation, i);
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: friendly.message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw friendly;
			}
		}
		return [returnData];
	}
}
