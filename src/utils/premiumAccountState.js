import {getContractAddresses,getPreviousGenerations,generationForEntryPoint} from '../contracts/addresses.js';
export function accountMetadataMatches(info,{address,smartAccountAddress,activeChainId}){return !!info&&String(info.owner).toLowerCase()===String(address).toLowerCase()&&String(info.account).toLowerCase()===String(smartAccountAddress).toLowerCase()&&Number(info.chainId)===Number(activeChainId);}
export function accountManifest(state){
 if(state.accountGenerationLoading)throw Error('Account contracts are still loading. Try again in a moment.');
 const chainId=Number(state.activeChainId),current=getContractAddresses(chainId),version=/^3\./.test(state.accountVersion||'')?3:/^2\./.test(state.accountVersion||'')?2:Number(state.protocolVersion)||null;
 const suite=state.accountEntryPoint?generationForEntryPoint(chainId,state.accountEntryPoint):version===3?current:version===2?getPreviousGenerations(chainId).find(g=>g.operational&&g.protocolVersion===2):null;
 if(!suite)throw Error('Account contracts are still loading. Try again in a moment.');
 const contracts=Object.fromEntries(Object.entries(suite).filter(([,value])=>typeof value==='string'&&/^0x[0-9a-f]{40}$/i.test(value)));
 return {chainId,account:state.smartAccountAddress,owner:state.address,version:state.accountVersion||String(version),contracts};
}
export function protectionIsLoading(state){return state?.accountGenerationLoading===true||state?.validatorLoading===true;}
export function keyDataIsLoading(state){return protectionIsLoading(state)||state?.keyDataLoading===true;}

export function accountPresentationMetadata(info,state){
 const metadataMatches=accountMetadataMatches(info,state),deployed=!!state.isAccountDeployed;
 const accountGenerationLoading=(deployed||!!state.address&&state.isAccountStateLoading)&&!metadataMatches;
 const validatorLoading=accountGenerationLoading||deployed&&!info?.validatorKnown;
 const keyDataLoading=validatorLoading||['pq','hybrid'].includes(state.activeValidator)&&!info?.keysKnown;
 const protocolVersion=accountGenerationLoading?null:metadataMatches?info.protocolVersion:deployed?null:3;
 return {metadataMatches,accountGenerationLoading,validatorLoading,keyDataLoading,protocolVersion,keysPerBatch:protocolVersion===3?64:protocolVersion===2?16:null,accountContracts:metadataMatches?info.contracts:!deployed?getContractAddresses(state.activeChainId):null};
}
