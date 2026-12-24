import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class TubeMetrixApi implements ICredentialType {
	name = 'tubeMetrixApi';

	displayName = 'TubeMetrix API';

	icon: Icon = {
		light: 'file:../nodes/TubeMetrix/tubemetrix.svg',
		dark: 'file:../nodes/TubeMetrix/tubemetrix.dark.svg',
	};

	documentationUrl = 'https://tubemetrix.net/api';

	properties: INodeProperties[] = [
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

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://tubemetrix.net',
			url: '/api/v1/me',
			method: 'GET',
		},
	};
}
