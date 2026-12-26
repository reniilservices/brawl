import"./wk-55SPJDAL.js";import"./wk-XTI72FVY.js";import"./wk-ZT6Q4BDM.js";import"./wk-63HXXU2S.js";import"./wk-4PRMCXNX.js";import"./wk-ZSBVDBHX.js";import"./wk-OB2HHSMP.js";import{C as a,M as p,t as c,w as m}from"./wk-M5A63Z5V.js";import"./wk-JWL25VC6.js";import"./wk-3M52ZR64.js";import"./wk-BAHPOVKH.js";import"./wk-N3NHQRSK.js";import"./wk-RHV2T5KF.js";import"./wk-OVASF6M6.js";import"./wk-SJZKBMN7.js";import"./wk-P7KYMXP7.js";var w=c`
  :host > wui-flex:first-child {
    height: 500px;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }

  :host > wui-flex:first-child::-webkit-scrollbar {
    display: none;
  }
`;var u=function(o,e,i,r){var l=arguments.length,t=l<3?e:r===null?r=Object.getOwnPropertyDescriptor(e,i):r,n;if(typeof Reflect=="object"&&typeof Reflect.decorate=="function")t=Reflect.decorate(o,e,i,r);else for(var f=o.length-1;f>=0;f--)(n=o[f])&&(t=(l<3?n(t):l>3?n(e,i,t):n(e,i))||t);return l>3&&t&&Object.defineProperty(e,i,t),t},s=class extends a{render(){return m`
      <wui-flex flexDirection="column" .padding=${["0","3","3","3"]} gap="3">
        <w3m-activity-list page="activity"></w3m-activity-list>
      </wui-flex>
    `}};s.styles=w;s=u([p("w3m-transactions-view")],s);export{s as W3mTransactionsView};
