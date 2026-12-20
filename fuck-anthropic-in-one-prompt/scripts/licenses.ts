import { readFileSync, lstatSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import list from "../data/licenses.json"
import { check } from "./web"

export const digest = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex")

export function render(id:string, holder:string, year:string, source?:string) {
  const entry = list.find(row=>row.id===id)
  check(entry && entry.mode!=="compare-only","Comparison only or unknown license")
  check(/^[12]\d{3}$/.test(year) && holder===holder.trim() && holder.length>0 &&
    holder.length<161 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(holder),"Invalid holder or year")
  let text: string
  if (entry.mode==="draft-preview") {
    text = readFileSync(join(import.meta.dir,"../assets/NACIR-0.1.txt"),"utf8")
  } else {
    check(source && lstatSync(source).isFile() && lstatSync(source).size<64000,"Supply a local pinned template")
    text = readFileSync(source,"utf8")
    check(digest(text)===entry.sha256,"Template hash mismatch; do not deploy")
  }
  const field = id==="mitnc" ? "Copyright (c) 2026 The Shop" : "Copyright (c) [YEAR] [COPYRIGHT HOLDER]"
  check(text.split(field).length===2, "Template fields changed")
  return text.replace(field,()=> "Copyright (c) "+year+" "+holder)
}

if(import.meta.main) {
  const [id,holder,year,destination,source] = process.argv.slice(2)
  if (!id || id==="list") console.log(JSON.stringify(list,null,2))
  else {
    check(destination?.endsWith(".preview"),"Write a new .preview file outside the target")
    const text=render(id,holder,year,source)
    writeFileSync(destination,text,{mode:0o600,flag:"wx"})
    console.log(JSON.stringify({id,sha256:digest(text),status:"preview only"}))
  }
}
