import { NextResponse } from "next/server";
/** Every previous URL-based response credential is permanently retired. */
export async function POST() { return NextResponse.json({error:"Not found"},{status:404}); }
