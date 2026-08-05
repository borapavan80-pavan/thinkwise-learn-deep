create policy "Users can read their own generated images"
on storage.objects for select to authenticated
using (bucket_id = 'generated-images' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "Users can upload their own generated images"
on storage.objects for insert to authenticated
with check (bucket_id = 'generated-images' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "Users can delete their own generated images"
on storage.objects for delete to authenticated
using (bucket_id = 'generated-images' and auth.uid()::text = (storage.foldername(name))[1]);