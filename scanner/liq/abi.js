// Multicall3, shared by the modules that read many values in one call.
import { parseAbi } from 'viem';

export const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
export const mcAbi = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[])',
]);
