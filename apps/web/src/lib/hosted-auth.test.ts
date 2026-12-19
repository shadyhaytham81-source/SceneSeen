import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {hostedSignIn, hostedRefresh, hostedLogout} from "./hosted-auth";

const request = vi.fn();
beforeEach(()=>{
  vi.stubEnv("SUPABASE_URL","https://auth.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY","sb_publishable_fixture");
  vi.stubGlobal("fetch",request);
});
afterEach(()=>{request.mockReset();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const tokens = {access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:3600};
const input = {email:"viewer@example.test",password:"fixture password",role:"admin"};
it("uses platform roles from the verified API only",async()=>{
  request.mockResolvedValueOnce(Response.json({...tokens,user:{role:"admin"}}))
    .mockResolvedValueOnce(Response.json({role:"viewer"}));
  const data = await (await hostedSignIn("login",input)).json();
  expect(data.user.role).toBe("viewer");
  expect(request.mock.calls[1][0]).toMatch(/\/api\/v1\/me$/);
  expect(request.mock.calls[1][1].headers.authorization).toBe("Bearer fixture-access");
  expect(JSON.parse(request.mock.calls[0][1].body)).not.toHaveProperty("role");
});
it("holds registration until email verification and does not accept role metadata",async()=>{
  request.mockResolvedValueOnce(Response.json({id:"user"}));
  expect(await (await hostedSignIn("register",input)).json()).toEqual({confirmation_required:true});
  expect(request.mock.calls[0][1].body).not.toContain("admin");
});
it("refuses a provider session when the API rejects it",async()=>{
  request.mockResolvedValueOnce(Response.json(tokens)).mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(new Response(null,{status:204}));
  const r = await hostedSignIn("login",input);
  expect(r.status).toBe(403);
  expect(await r.text()).not.toContain("fixture-access");
  expect(request.mock.calls[2][0]).toContain("logout?scope=local");
});
it("distinguishes temporary refresh failures from expiry",async()=>{
  request.mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(new Response(null,{status:400})).mockResolvedValueOnce(Response.json(tokens));
  expect(await hostedRefresh("test")).toBe("later");
  expect(await hostedRefresh("test")).toBe("ended");
  expect(await hostedRefresh("test")).toEqual(tokens);
});
it("never sends credentials to plaintext auth origins",async()=>{
  vi.stubEnv("SUPABASE_URL","http://auth.example.test");
  await expect(hostedLogout("test")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
