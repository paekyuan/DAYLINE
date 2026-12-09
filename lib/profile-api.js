import {readProfile,saveProfile} from './account-profile.js';
import {usageSummary} from './ai-usage.js';
import {indexConsoleProfile} from './console-admin.js';

export async function accountProfilePacket(env,owner,body,now,identityOnly=false){
  const entry=body?await saveProfile(env,owner,body,now):await readProfile(env,owner);
  if(body)try{await indexConsoleProfile(env,owner,entry.profile);}catch{console.warn('Console profile indexing skipped');}
  const plan=await usageSummary(env,owner,now);
  const {about,style,enabled,...identity}=entry.profile;
  delete identity.photo;
  const profile=identityOnly?identity:{...identity,about,style,enabled};
  return {profile,revision:entry.revision,plan:{id:plan.plan,name:plan.name,type:plan.planType,expiresAt:plan.expiresAt}};
}
