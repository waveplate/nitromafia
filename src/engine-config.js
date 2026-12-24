export const ENGINE_PARAMETERS={cylinders:4,intakeWaveguideLength:58,exhaustWaveguideLength:200,extractorWaveguideLength:77,intakeOpenReflectionFactor:.237,intakeClosedReflectionFactor:1,exhaustOpenReflectionFactor:1,exhaustClosedReflectionFactor:1,ignitionTime:.01,straightPipeWaveguideLength:119,straightPipeReflectionFactor:1,mufflerElementsLength:[100,53,98,100],action:.1,outletWaveguideLength:65,outletReflectionFactor:.013};
export const ENGINE_DEFAULTS={...ENGINE_PARAMETERS,volume:.22,intakeVolume:.58,blockVolume:1,outletVolume:.58};
export const ENGINE_FIELDS=[
  ['volume','Engine volume',0,1,.01,'percent'],
  ['intakeVolume','Intake volume',0,1,.01,'percent'],
  ['blockVolume','Engine block volume',0,1,.01,'percent'],
  ['outletVolume','Exhaust volume',0,1,.01,'percent'],
  ['cylinders','Cylinders',1,8,1],
  ['ignitionTime','Ignition time',.01,.5,.001],
  ['intakeWaveguideLength','Intake length',1,200,1,'samples'],
  ['exhaustWaveguideLength','Exhaust length',1,200,1,'samples'],
  ['extractorWaveguideLength','Extractor length',1,200,1,'samples'],
  ['intakeOpenReflectionFactor','Intake · open reflection',0,1,.001],
  ['intakeClosedReflectionFactor','Intake · closed reflection',0,1,.01],
  ['exhaustOpenReflectionFactor','Exhaust · open reflection',0,1,.001],
  ['exhaustClosedReflectionFactor','Exhaust · closed reflection',0,1,.01],
  ['straightPipeWaveguideLength','Straight pipe length',1,500,1,'samples'],
  ['straightPipeReflectionFactor','Straight pipe reflection',0,1,.001],
  ['mufflerElementsLength.0','Muffler chamber 1',1,100,1,'samples'],
  ['mufflerElementsLength.1','Muffler chamber 2',1,100,1,'samples'],
  ['mufflerElementsLength.2','Muffler chamber 3',1,100,1,'samples'],
  ['action','Muffler action',0,.2,.01],
  ['outletWaveguideLength','Outlet length',1,100,1,'samples'],
  ['outletReflectionFactor','Outlet reflection',0,1,.001],
  ['mufflerElementsLength.3','Muffler chamber 4',1,100,1,'samples'],
];
export function engineValue(config,path){return path.split('.').reduce((value,key)=>value?.[key],config);}
export function setEngineValue(config,path,value){const [key,index]=path.split('.');if(index!==undefined)config[key][Number(index)]=value;else config[key]=value;}
export function sanitizeEngineConfig(saved={}){
  const config=structuredClone(ENGINE_DEFAULTS);
  for(const [key,,min,max,step] of ENGINE_FIELDS){const value=engineValue(saved,key);if(value!==undefined&&Number.isFinite(Number(value)))setEngineValue(config,key,Number((Math.round(Math.max(min,Math.min(max,Number(value)))/step)*step).toFixed(3)));}
  return config;
}
export function loadEngineConfig(){try{return sanitizeEngineConfig(JSON.parse(localStorage.getItem('nitromafia-engine')||'{}')||{});}catch{return sanitizeEngineConfig();}}
export function engineParameters(config){return Object.fromEntries(Object.keys(ENGINE_PARAMETERS).map(key=>[key,config[key]]));}
