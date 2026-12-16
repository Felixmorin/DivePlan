"use client";
import {useState} from 'react';
import {ReplayEditor} from '../studio';
import {ReplayPlayer} from '@/components/replay/player';
import type {Story} from '@/lib/replay/model';
export function DemoReplay({stories}:{stories:Story[]}){const [editing,setEditing]=useState(true);const [draft,setDraft]=useState(stories);return editing?<ReplayEditor demo onDraftChange={setDraft} replay={{id:'demo',campaignId:'demo',athleteId:'demo',name:'Émile · 2026',groupName:'Démonstration',stories:draft,revision:0,ready:false,published:false,viewed:false}} close={()=>setEditing(false)}/>:<main style={{background:'#131B19',color:'white',minHeight:'100dvh',padding:24}}><a href="/coach/replay">← Studio</a><button onClick={()=>setEditing(true)}>Éditer la démonstration</button><h1>Démonstration : données fictives</h1><ReplayPlayer stories={draft}/></main>;}
