import { useState } from 'react';
import { platform } from '@/api/platform';
import { TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { Message } from '@/components/Message';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { useStartScan } from '@/lib/useStartScan';
import { useSaved, useDeviceSaved, useAccount, connect, disconnect, reload, importLocal } from '@/state/saved';
import { space, usePalette } from '@/theme';

export default function Saved() {
  const saved = useSaved();
  const c = usePalette();
  const account = useAccount();
  const local = useDeviceSaved();
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [shown,setShown] = useState(false);
  const field = {padding:14,backgroundColor:c.surface,color:c.text,borderRadius:12};
  const { start, notice } = useStartScan();
  return (
    <Screen title={copy.saved.title}>
      {platform && <View style={{gap:12,paddingVertical:18}}>
        {account.busy ? <Txt>Syncing…</Txt> : account.items ? <>
          <Txt>Saved to your SceneSeen account</Txt>
          <Button label="Refresh saved products" onPress={reload}/>
          {!!local.length && <Button kind="secondary" label="Copy device saves to this account" onPress={importLocal}/>}
          <Button kind="secondary" label="Sign out" onPress={disconnect}/>
        </> : <>
          <Txt>Sign in to sync your saves. Guest saves stay on this device.</Txt>
          <TextInput style={field} accessibilityLabel="Email" placeholder="Email" placeholderTextColor={c.text} autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="email" textContentType="username" keyboardType="email-address" value={email} onChangeText={setEmail}/>
          <TextInput style={field} accessibilityLabel="Password" placeholder="Password" placeholderTextColor={c.text} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword}/>
          <Button kind="secondary" label={shown ? 'Hide password' : 'Show password'} onPress={()=>setShown(!shown)}/>
          <Button label="Sign in" onPress={()=>{void connect(email,password);setPassword('');setShown(false);}}/>
        </>}
        {!!account.message && <Txt accessibilityRole="alert">{account.message}</Txt>}
      </View>}
      {saved.length === 0 ? (
        <Message title={copy.saved.emptyTitle} body={copy.saved.emptyBody}>
          <Button icon="camera" label={copy.saved.scan} onPress={() => start('camera')} />
          {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
        </Message>
      ) : (
        <View style={{ paddingTop: space.m }}>
          <ProductGrid>
            {saved.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        </View>
      )}
    </Screen>
  );
}
