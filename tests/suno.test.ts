import { expect, test } from 'vitest'
import { clipIds, clipResults, musicArguments, toolPayload } from '../server/suno.mjs'
const id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const schema={inputSchema:{properties:{lyrics:{},style:{},title:{},vocal_gender:{},idempotency_key:{}},required:['lyrics','style','idempotency_key']}}
test('Suno create adapter sends exact lyrics, confirmed fields and an idempotency key',()=>{
 const data=musicArguments(schema,{title:'Весна',lyrics:'[Куплет]\nВесна іде',style:'Іспанська гітара',vocal_gender:'female'})
 expect(data).toMatchObject({title:'Весна',lyrics:'[Куплет]\nВесна іде',style:'Іспанська гітара',vocal_gender:'female'})
 expect(data.idempotency_key).toMatch(/^[\da-f-]{36}$/)
 expect(()=>musicArguments({inputSchema:{properties:{lyrics:{},style:{}}}},data)).toThrow('unsupported')
 expect(()=>musicArguments(schema,{...data,lyrics:''})).toThrow('invalid')
})
test('Suno tool response validation and ready link allowlist',()=>{
 expect(toolPayload({content:[{type:'text',text:JSON.stringify({clip_ids:[id]})}]})).toEqual({clip_ids:[id]})
 expect(clipIds({clip_ids:[id,id]})).toEqual([id])
 expect(()=>clipIds({clip_ids:['bad']})).toThrow('invalid')
 expect(clipResults({clips:[{id,status:'streaming',song_url:'https://suno.com/song/'+id}]},[id])).toEqual([{id,status:'streaming',url:'https://suno.com/song/'+id}])
 expect(clipResults({clips:[{id,status:'streaming',song_url:'https://evil.test'}]},[id])[0].url).toBeUndefined()
 expect(()=>toolPayload({isError:true})).toThrow('provider')
})
