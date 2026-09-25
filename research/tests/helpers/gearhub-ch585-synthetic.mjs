import assert from 'node:assert/strict';

const scalarCodes = {profile:130,debounce:132,scrollUpTime:133,sleepWireless:134,sleepBt:135,rate:136,
  liftOff:145,angleSnap:146,ripple:147,motionSync:148,fps:149,countDown:139};
const settings = {4:['debounce',9],5:['scrollUpTime',10],6:['sleepWireless',11],7:['sleepBt',13],
  8:['rate',15],17:['liftOff',16],18:['angleSnap',17],19:['ripple',18],20:['motionSync',19],21:['fps'],11:['countDown']};
const word = (raw,offset,value) => { raw[offset] = value & 255; raw[offset+1] = value >> 8; };
const check = raw => 255 - (raw.subarray(0,7).reduce((a,b)=>a+b,0)&255);

// Invented device state. No hardware trace or vendor execution.
export class SyntheticCh585 {
  source = 'synthetic';
  correlation = 'synthetic-per-exchange';
  sourceVersion = 'desktop-3.1.12';
  family = 'ch585';
  connection = 'usb';
  leaseKey = {};
  epoch = 'ch585-epoch-1';
  reportFormat = 'payload64';
  descriptor = {vendorId:0x3151,productId:0x5043,usagePage:0xffff,usage:2};
  reads = [];
  writes = [];
  active = 0;
  maxActive = 0;
  ackOnly = false;
  bufferOffset = 0;
  useDataView = false;
  beforeRead;
  transformReply;
  beforeWrite;
  afterWrite;
  settleHook;

  constructor() {
    const identity = new Uint8Array(64); identity[0]=143;
    new DataView(identity.buffer).setUint32(1,3016,true); word(identity,5,0x1234);
    const options = Uint8Array.from({length:64},(_,i)=>(i*7+19)&255);
    options[0]=159;options[8]=2;options[9]=4;options[10]=10;
    word(options,11,120);word(options,13,120);
    options.set([1,1,0,0,1],15);options.set([1,2,4,8,129,130,132,119],20);
    const scalars = {};
    const offsets = {profile:8,debounce:9,scrollUpTime:10,sleepWireless:11,sleepBt:13,
      rate:15,liftOff:16,angleSnap:17,ripple:18,motionSync:19};
    for(const [name,command] of Object.entries(scalarCodes)) {
      const p=Uint8Array.from({length:64},(_,i)=>(i*5+31)&255);p[0]=command;
      p[1]=name==='fps'?0:name==='countDown'?5:options[offsets[name]];
      if(name==='sleepWireless'||name==='sleepBt')p[2]=options[offsets[name]+1];
      scalars[name]=p;
    }
    const profiles=Array.from({length:8},(_,profile)=>{
      const dpi=Uint8Array.from({length:64},(_,i)=>(i*11+profile)&255);
      dpi.set([144,profile,1,6]);dpi[7]=check(dpi);
      for(let i=0;i<8;i++){word(dpi,8+i*2,800+i*400+profile*50);word(dpi,24+i*2,850+i*400+profile*50);}
      const keys=Uint8Array.from({length:64},(_,i)=>(i*13+profile)&255);
      keys.set([1,0,240,0,1,0,241,0,1,0,242,0,1,0,244,0,1,0,243,0]);
      return {dpi,keys};
    });
    this.state={identity,options,scalars,profiles};
  }

  switchProfile(profile){this.state.options[8]=profile;this.state.scalars.profile[1]=profile;}
  async read(request,exchange,signal){
    this.active++;this.maxActive=Math.max(this.maxActive,this.active);
    const epoch=this.epoch;
    try {
      signal.throwIfAborted();assert.equal(request.length,64);assert.equal(request[7],check(request));
      this.reads.push({request:request.slice(),exchange});
      await this.beforeRead?.(request,this,signal);
      signal.throwIfAborted();
      let data,kind,profile;
      if(request[0]===143){data=this.state.identity;kind='identity';}
      else if(request[0]===159){data=this.state.options;kind='options';}
      else if(request[0]===144){profile=request[1];data=this.state.profiles[profile].dpi;kind='dpi';}
      else if(request[0]===129){assert.equal(request[2],1);profile=request[1];data=this.state.profiles[profile].keys;kind='keys';}
      else {kind=Object.keys(scalarCodes).find(k=>scalarCodes[k]===request[0]);assert.ok(kind);data=this.state.scalars[kind];}
      data=Uint8Array.from(data);
      if(this.reportFormat==='report65')data=Uint8Array.from([0,...data]);
      if(this.bufferOffset||this.useDataView){
        const backing=Buffer.alloc(this.bufferOffset+data.length+7,0xcc);backing.set(data,this.bufferOffset);
        data=this.useDataView?new DataView(backing.buffer,backing.byteOffset+this.bufferOffset,data.length):backing.subarray(this.bufferOffset,this.bufferOffset+data.length);
      }
      const reply={token:exchange.token,sequence:exchange.sequence,epoch,kind,profile,
        sourceVersion:'desktop-3.1.12',family:'ch585',reportId:0,data};
      return this.transformReply?await this.transformReply(reply,request,this,signal):reply;
    } finally {this.active--;}
  }

  async write(request,signal){
    this.active++;this.maxActive=Math.max(this.maxActive,this.active);
    try {
      signal.throwIfAborted();assert.equal(request.length,64);assert.equal(request[7],check(request));
      this.writes.push(request.slice());await this.beforeWrite?.(request,this,signal);signal.throwIfAborted();
      if(this.ackOnly)return {ack:true,requested:request.slice()};
      if(Object.hasOwn(settings,request[0])){
        const [name,offset]=settings[request[0]];
        this.state.scalars[name][1]=request[1];
        if(offset!==undefined)this.state.options[offset]=request[1];
        if(request[0]===6||request[0]===7){this.state.scalars[name][2]=request[2];this.state.options[offset+1]=request[2];}
      } else if(request[0]===16){
        const profile=request[1],oldChecksum=this.state.profiles[profile].dpi[7];
        this.state.profiles[profile].dpi=request.slice();this.state.profiles[profile].dpi[0]=144;
        this.state.profiles[profile].dpi[7]=oldChecksum;
      } else if(request[0]===0){
        this.state.profiles[this.state.options[8]].keys.set(request.subarray(8,12),request[1]*4);
      } else throw new Error('Out-of-scope synthetic SET');
      await this.afterWrite?.(request,this,signal);signal.throwIfAborted();
      return {ack:true};
    } finally {this.active--;}
  }
  async settle(signal){signal.throwIfAborted();await this.settleHook?.(this,signal);signal.throwIfAborted();}
}

export function channelAlias(peer){
  return {
    get source(){return peer.source;},get correlation(){return peer.correlation;},
    get sourceVersion(){return peer.sourceVersion;},get family(){return peer.family;},
    get connection(){return peer.connection;},get leaseKey(){return peer.leaseKey;},get epoch(){return peer.epoch;},
    get reportFormat(){return peer.reportFormat;},get descriptor(){return peer.descriptor;},
    read:(...args)=>peer.read(...args),write:(...args)=>peer.write(...args),settle:(...args)=>peer.settle(...args),
  };
}
