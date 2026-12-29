// Pinned Firefox Remote Settings attachments for the English → Chinese
// models (Simplified v2.2, Traditional v2.0). Validate every byte before use.
// https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records
import type { Pack } from '../shared/caption'
import type { ModelFile } from './model'

const cdn = 'https://firefox-settings-attachments.cdn.mozilla.net/'
export const translationFiles: Record<Pack, ModelFile[]> = {
  'en-zh-Hans': [
    {
      name: 'lex',
      bytes: 6506248,
      hash: '4a5e5827788060f1d718a8132b69440929387514a045796e9b77f935db68c055',
      url: cdn + 'main-workspace/translations-models/da8fccc0-31df-4665-9703-96d36606e019.bin'
    },
    {
      name: 'model',
      bytes: 43849787,
      hash: '4e5accc141373565ddc8fa1565bceaa8d0c3482a82cab8131c719ebcc6c2157c',
      url: cdn + 'main-workspace/translations-models/a7ff7d5e-e67e-406c-a34b-a7edea35b10e.bin'
    },
    {
      name: 'srcvocab',
      bytes: 806952,
      hash: 'bd9b65504acc6d9726dd281f7defc2adb7c2c22d0688fe2f84697de25197c8c5',
      url: cdn + 'main-workspace/translations-models/ea98c52c-58dc-45d5-af23-38f2b029d020.spm'
    },
    {
      name: 'trgvocab',
      bytes: 772004,
      hash: 'aded6993c36e440284d11cec3f6b8aef9c0e43188a772d80be342a713adf223d',
      url: cdn + 'main-workspace/translations-models/bddbda68-d4d2-4317-a0a1-119caa47525e.spm'
    }
  ],
  'en-zh-Hant': [
    {
      name: 'lex',
      bytes: 4057188,
      hash: 'd891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b',
      url:
        cdn +
        'main-workspace/translations-models/20260522194159--13a8d548-8d6a-46f6-ab8d-ea19098b7fe8--6cf4bdcb-dbe5-4e2d-af40-a02b440fdcc9.bin'
    },
    {
      name: 'model',
      bytes: 43849787,
      hash: '559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520',
      url:
        cdn +
        'main-workspace/translations-models/20260522194155--76d2a34e-7ef2-4829-ac1a-a1319b852dc5--72be7771-db83-4218-bec5-44f021cbf00b.bin'
    },
    {
      name: 'srcvocab',
      bytes: 803694,
      hash: '2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea',
      url:
        cdn +
        'main-workspace/translations-models/20260522194144--b93467f8-2c0b-43f4-a662-19cae5c7f899--ae44a945-6ed0-44d2-88ac-d4b9c25f6c3a.spm'
    },
    {
      name: 'trgvocab',
      bytes: 751671,
      hash: '22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c',
      url:
        cdn +
        'main-workspace/translations-models/20260522194157--52f509a0-ac8b-48bf-ba9f-0c61a064a00a--85418cc0-208e-440b-ac6f-c56d242ca430.spm'
    }
  ]
}
