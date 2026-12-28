const bossInlineCSS = `
:host{all:initial;display:block;box-sizing:border-box;max-width:100%;font:13px/1.55 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#253747;
  --blue: #002fa7;
  --blue-hover: #002480;
  --blue-tint: #ebf0ff;
  --blue-soft: #f5f7ff;
  --blue-line: #d5defa;
  --line:#e4ebf0;--muted:#607080;--green:#007e75;font-variant-numeric:tabular-nums}
:host([hidden]),[hidden]{display:none!important}
*,*:before,*:after{box-sizing:border-box}
button,select,input{font:inherit;color:inherit;margin:0}
button{padding:0;cursor:pointer;background:none;border:0;border-radius:4px;white-space:nowrap;line-height:1.55}
button:enabled:hover{color:var(--blue-hover);background:var(--blue-soft)}
button:disabled{cursor:default;color:#8a99a7}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
input[type=checkbox],input[type=radio]{accent-color:var(--blue);cursor:pointer}
.box{container-type:inline-size;min-width:0}
.tools,.counts,.metric,.acts,.datarow,.inline-value,.itemHead,.rowend,.range,.dialogbody label{display:flex;align-items:center}
.tools,.metric,.datarow,.counts,.acts,.range{flex-wrap:wrap}
.tools{background:#fff;padding:8px 11px;gap:8px;border:1px solid #dce6ee;border-radius:6px 6px 0 0}
.tools .job{font-size:14px;line-height:25px;max-width:200px;font-weight:600;overflow:hidden;text-overflow:ellipsis;padding:0 7px 0 1px}
.job:before{content:"";display:inline-block;width:3px;height:14px;vertical-align:-2px;background:var(--blue);margin-right:8px}
.job:after{content:"⌄";margin-left:7px;color:#80909d;font-weight:400}
.query,.score-title,.range input,.range select{outline-offset:0;min-width:0;border:1px solid #c8d5df;border-radius:4px;padding:5px 10px;height:32px;background:#fff}
.query{flex:1 1 180px;font-size:13px}
.query::placeholder{color:#85919e}
.sbtn,.plain,.basic{padding:5px 10px;min-height:31px}
.sbtn,.ok{background:var(--blue);color:#fff;font-weight:560;padding-inline:15px}
.sbtn:not(:disabled):hover,.ok:enabled:hover{background:var(--blue-hover);color:white;border-color:var(--blue-hover)}
.sbtn:disabled{background:#e7edf2;color:#657786}
.plain{border:1px solid #d4dfe7;background:white;color:#344d61}
.plain.active,.plain.active:enabled:hover{color:#a64b19;border-color:#e6c5ad}
.counts{background:#fff;gap:6px;padding:5px 10px;border:1px solid #dce6ee;border-top:none;border-radius:0 0 6px 6px}
.metric{gap:2px}
.metric button{padding:2px 10px;line-height:22px;color:#4b5d6d}
.metric b{font-weight:550;margin-left:3px}
.metric button[aria-pressed=true],.metric button[aria-pressed=true]:hover{font-weight:600;background:var(--blue-tint);color:var(--blue)}
.note{margin-left:auto;color:var(--muted);font-size:12px;padding-right:4px}
.lnk,.acts button{color:var(--blue);padding:2px 4px}
.notice{padding:5px 12px;background:#f6f9fc;color:#526576;overflow-wrap:anywhere}
.notice button{margin-left:10px}
.datarow{background:#fff;gap:4px 14px;padding:6px 18px;border-top:1px solid var(--line);border-radius:0 0 9px 9px;min-height:38px}
.inline-value{min-width:0;flex:1 1 220px;gap:14px}
.state{white-space:nowrap;color:#5c6c7b;font-weight:500}
[data-state=busy] .state{color:var(--blue)}
[data-state=fail] .state,[data-state=uncertain] .state,.warn{color:#ad4b18}
.num{font-size:16px;line-height:23px;font-weight:650;color:var(--green);white-space:nowrap}
.question{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#415466}
.acts{gap:4px 13px;justify-content:flex-end}
.acts button[data-act=single]{font-weight:550}
.acts .saved,.acts .saved:enabled:hover{color:#aa6902}
.acts label{display:flex;align-items:center;gap:5px;cursor:pointer;color:#596977}
.extra{margin:0;display:grid;grid-template-columns:max-content 1fr;gap:6px 20px;padding:13px 18px;border-top:1px solid var(--blue-line);background:var(--blue-soft);border-radius:0 0 7px 7px;line-height:1.65}
.extra dt{color:#647685;padding-top:1px}
.extra dd{margin:0;white-space:pre-line;overflow-wrap:anywhere}
dialog{margin:auto;padding:0;max-width:94vw;max-height:94vh;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:9px;box-shadow:0 18px 70px #142b4333;color:#253747;font:14px/1.6 "PingFang SC","Microsoft YaHei",sans-serif}
dialog::backdrop{background:#162b414d}
.itemHead{justify-content:space-between;font-size:16px;font-weight:620;padding:13px 18px;border-bottom:1px solid var(--line)}
.itemHead .close{font-size:20px;line-height:24px;padding:0 6px;color:var(--muted)}
.dialogbody{max-height:68vh;overflow:auto;overflow-wrap:anywhere;padding:16px 20px}
.dialogbody p{margin:0 0 11px}
.dialogbody p:last-child{margin-bottom:0}
.dialogbody .sub{color:var(--muted);font-size:13px}
.dialogbody .err{color:#b54425}
.dialogbody .err:empty{display:none}
.dialogbody .summary{background:var(--blue-soft);border-radius:5px;padding:10px 12px;line-height:1.8}
.dialogbody label{gap:8px;margin:2px 0 11px}
.dialogbody .score-label{display:grid;grid-template-columns:auto 1fr;gap:12px}
.menu{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:0 0 15px}
.follow-box{padding:10px 12px;background:var(--blue-soft);border:1px solid var(--blue-line);border-radius:5px;margin:12px 0}
.dialogbody .follow-box label{font-weight:550;cursor:pointer;margin:0}
.follow-box:has(input[type=checkbox]:checked){border-color:var(--blue);background:var(--blue-tint)}
.follow-options{padding-top:11px}
.follow-box input[type=checkbox]{width:15px;height:15px}
.range{gap:7px;margin-bottom:12px}
.range input{width:73px}
.ranking button{display:block;text-align:left;white-space:normal;width:100%;border-bottom:1px solid var(--line);padding:7px 8px}
.ranking b{color:var(--green);margin-right:12px}
.rowend{justify-content:flex-end;gap:10px;padding:12px 19px 15px;border-top:1px solid var(--line)}
.basic{padding-inline:16px;border:1px solid #d6dfe7}
.basic.ok{border-color:var(--blue)}
table{border-collapse:collapse;table-layout:fixed;width:100%;min-width:350px;font-size:13px}
th,td{border:1px solid #e0e6ef;padding:8px;vertical-align:top;overflow-wrap:anywhere;text-align:left}
th{width:80px;font-weight:500;color:#64748b}
th,tr:first-child td{background:#f4f7fc}
@container(max-width:790px){.tools{gap:6px;padding:7px 9px}.sbtn,.plain{padding-inline:8px}.tools .job{max-width:145px}.query{flex-basis:145px}.metric button{padding:2px 6px}.datarow{padding-inline:12px}.acts{gap:5px}.note{margin-left:5px}}
@container(max-width:610px){.tools .job{max-width:145px}.query{flex-basis:55%}.datarow{gap:3px}.acts{margin-left:auto}.inline-value{flex-basis:100%}.menu{grid-template-columns:repeat(2,1fr)}.acts,.metric{font-size:12px}.note{margin-left:6px}}
`;
