'use strict';

class TubeMetrixApi {
	constructor() {
		this.name = 'tubeMetrixApi';
		this.displayName = 'TubeMetrix API';
		this.documentationUrl = 'https://tubemetrix.net/api';
		this.properties = [
			{
				displayName: 'API Key',
				name: 'apiKey',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				required: true,
				description:
					'Your TubeMetrix API key (starts with tmx_live_). Create one at https://tubemetrix.net/api — creating a key requires a minimum balance of 10,000 prepaid Points (1 credit = 100 points).',
			},
		];
		this.authenticate = {
			type: 'generic',
			properties: {
				headers: {
					Authorization: '=Bearer {{$credentials.apiKey}}',
				},
			},
		};
		this.test = {
			request: {
				baseURL: 'https://tubemetrix.net',
				url: '/api/v1/me',
				method: 'GET',
			},
		};
	}
}

module.exports = { TubeMetrixApi };
