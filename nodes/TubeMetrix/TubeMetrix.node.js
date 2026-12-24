'use strict';

const { randomUUID, createHash } = require('crypto');

const BASE_URL = 'https://tubemetrix.net';

const OPERATIONS = {
	comments: { method: 'POST', path: '/api/v1/comments', rowsKey: 'comments' },
	communityComments: { method: 'POST', path: '/api/v1/community-comments', rowsKey: 'comments' },
	liveChat: { method: 'POST', path: '/api/v1/live-chat', rowsKey: 'messages' },
	transcript: { method: 'POST', path: '/api/v1/transcript', rowsKey: 'segments' },
	streamEarnings: { method: 'POST', path: '/api/v1/stream-earnings', rowsKey: null },
	balance: { method: 'GET', path: '/api/v1/me', rowsKey: null },
};

function buildBody(ctx, operation, i) {
	const url = ctx.getNodeParameter('url', i);
	if (!url || !String(url).trim()) {
		throw new Error('TubeMetrix: a YouTube URL is required for this operation.');
	}
	const body = { url: String(url).trim() };
	if (operation === 'comments' || operation === 'communityComments') {
		body.max_comments = ctx.getNodeParameter('maxComments', i);
		body.include_replies = ctx.getNodeParameter('includeReplies', i);
	}
	if (operation === 'liveChat') {
		body.max_messages = ctx.getNodeParameter('maxMessages', i);
	}
	if (operation === 'transcript') {
		const language = ctx.getNodeParameter('language', i);
		if (language) body.language = language;
		body.max_words = ctx.getNodeParameter('maxWords', i);
	}
	if (['comments', 'communityComments', 'liveChat'].includes(operation)) {
		const token = ctx.getNodeParameter('continuationToken', i);
		if (token) body.continuation_token = token;
	}
	return body;
}

function idempotencyKey(ctx, operation, i) {
	try {
		const execId = typeof ctx.getExecutionId === 'function' ? ctx.getExecutionId() : '';
		if (execId) {
			return createHash('sha256').update(execId + ':' + i + ':' + operation).digest('hex').slice(0, 48);
		}
	} catch (e) { /* fall through */ }
	return randomUUID();
}

function friendlyError(error, operation) {
	const status = error.statusCode || error.httpCode || (error.response && error.response.status);
	let detail = '';
	const data = (error.response && error.response.data) || error.error || null;
	if (data && typeof data === 'object') {
		const raw = data.message || data.error || data.code || '';
		detail = typeof raw === 'string' ? raw : (raw && raw.message) || '';
	} else if (typeof data === 'string') {
		detail = data.slice(0, 300);
	}
	const hints = {
		401: 'Invalid or revoked API key. Create/check your key at https://tubemetrix.net/api (minimum 10,000 Points balance to create).',
		402: 'Not enough Points. Top up at https://tubemetrix.net/pricing — Points never expire.',
		404: 'Video/post not found, private, or comments/chat unavailable. Empty/error results cost 0 Points.',
		429: 'Rate limit hit (10 requests/min per key). Wait a minute or slow the workflow down.',
	};
	const hint = hints[status] ? ' ' + hints[status] : '';
	const err = new Error(
		`TubeMetrix ${operation} failed${status ? ' (HTTP ' + status + ')' : ''}${detail ? ': ' + detail : ''}.${hint}`,
	);
	err.statusCode = status;
	return err;
}

class TubeMetrix {
	constructor() {
		this.description = {
			displayName: 'TubeMetrix',
			name: 'tubeMetrix',
			icon: 'file:tubemetrix.svg',
			group: ['transform'],
			version: 1,
			subtitle: '={{$parameter["operation"]}}',
			description:
				'Fetch YouTube comments, Community Post comments, live chat replays, transcripts and stream earnings via TubeMetrix prepaid Points (1 credit = 100 points, charged by data returned, minimum 10 points per call, 0 on empty/error).',
			defaults: { name: 'TubeMetrix' },
			inputs: ['main'],
			outputs: ['main'],
			credentials: [{ name: 'tubeMetrixApi', required: true }],
			properties: [
				{
					displayName: 'Operation',
					name: 'operation',
					type: 'options',
					noDataExpression: true,
					default: 'comments',
					options: [
						{ name: 'Get Video / Shorts Comments', value: 'comments', description: 'Up to 1,000 comments with nested replies · 1 point per 10 comments, min 10 points' },
						{ name: 'Get Community Post Comments', value: 'communityComments', description: 'Direct Community Post URL only · 1 point per 10 comments, min 10 points' },
						{ name: 'Get Live Chat Replay', value: 'liveChat', description: 'Up to 3,000 messages incl. Super Chats & Jewels · 1 point per 30 messages, min 10 points' },
						{ name: 'Get Transcript', value: 'transcript', description: '1 point per 150 words, min 10 points · no captions = 0 points' },
						{ name: 'Get Stream Earnings', value: 'streamEarnings', description: 'Super Chat / Membership / Jewels audit · 100 points per stream' },
						{ name: 'Get Points Balance', value: 'balance', description: 'Free · points balance, key prefix and rate limits' },
					],
				},
				{
					displayName: 'YouTube URL',
					name: 'url',
					type: 'string',
					default: '',
					required: true,
					placeholder: 'https://www.youtube.com/watch?v=VIDEO_ID',
					description: 'Video, Shorts, live stream or Community Post URL (Community Post operation needs a direct /post/Ugk... URL)',
					displayOptions: { hide: { operation: ['balance'] } },
				},
				{
					displayName: 'Max Comments',
					name: 'maxComments',
					type: 'number',
					typeOptions: { minValue: 1, maxValue: 1000 },
					default: 1000,
					description: 'Comments per call (one chunk). Use the continuation token for the next chunk.',
					displayOptions: { show: { operation: ['comments', 'communityComments'] } },
				},
				{
					displayName: 'Include Replies',
					name: 'includeReplies',
					type: 'boolean',
					default: true,
					displayOptions: { show: { operation: ['comments', 'communityComments'] } },
				},
				{
					displayName: 'Max Messages',
					name: 'maxMessages',
					type: 'number',
					typeOptions: { minValue: 1, maxValue: 3000 },
					default: 3000,
					description: 'Live chat messages per call (one chunk). Use the continuation token for the next chunk.',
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
					description: 'Word cap so a long video cannot surprise-charge you (1 point per 150 words returned, minimum 10 points)',
					displayOptions: { show: { operation: ['transcript'] } },
				},
				{
					displayName: 'Continuation Token',
					name: 'continuationToken',
					type: 'string',
					default: '',
					description: 'Token from a previous call (has_more = true) to fetch the next chunk. Each chunk is charged by data returned (minimum 10 points).',
					displayOptions: { show: { operation: ['comments', 'communityComments', 'liveChat'] } },
				},
				{
					displayName: 'Output',
					name: 'output',
					type: 'options',
					default: 'single',
					options: [
						{ name: 'Single Item (Full Response)', value: 'single' },
						{ name: 'One Item per Row', value: 'rows', description: 'Split comments/messages/segments into separate items (handy for Sheets/DB nodes)' },
					],
					displayOptions: { show: { operation: ['comments', 'communityComments', 'liveChat', 'transcript'] } },
				},
			],
		};
	}

	async execute() {
		const items = this.getInputData();
		const returnData = [];
		const credentials = await this.getCredentials('tubeMetrixApi');
		if (!credentials || !credentials.apiKey) {
			throw new Error('TubeMetrix: API key is missing. Add it in the TubeMetrix API credential (create a key at https://tubemetrix.net/api).');
		}

		for (let i = 0; i < items.length; i++) {
			const operation = this.getNodeParameter('operation', i);
			const spec = OPERATIONS[operation];
			try {
				const options = {
					method: spec.method,
					url: BASE_URL + spec.path,
					headers: {
						Authorization: 'Bearer ' + credentials.apiKey,
						'Content-Type': 'application/json',
						// Deterministic per execution+item+operation: node retries in same execution cannot double-charge; new execution = new key.
						'Idempotency-Key': idempotencyKey(this, operation, i),
					},
					json: true,
					timeout: 120000,
				};
				if (spec.method === 'POST') options.body = buildBody(this, operation, i);

				const response = await this.helpers.httpRequest(options);
				const output = spec.rowsKey ? this.getNodeParameter('output', i) : 'single';

				if (output === 'rows' && spec.rowsKey && Array.isArray(response[spec.rowsKey])) {
					for (const row of response[spec.rowsKey]) {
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
					if (response[spec.rowsKey].length === 0) {
						returnData.push({ json: response, pairedItem: { item: i } });
					}
				} else {
					returnData.push({ json: response, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: friendlyError(error, operation).message }, pairedItem: { item: i } });
					continue;
				}
				throw friendlyError(error, operation);
			}
		}
		return [returnData];
	}
}

module.exports = { TubeMetrix };
