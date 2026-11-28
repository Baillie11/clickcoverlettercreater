"use strict";
const form = document.querySelector("#recovery");
const resetting = location.pathname.endsWith("/reset-password");
const resetToken = location.hash.slice(1);
if (resetting) {
  history.replaceState(null,"",location.pathname);
  document.querySelector("#heading").textContent = "Choose a new password";
  document.querySelector("#help").textContent = "Use at least 12 characters. Your other administrator sessions will be signed out.";
  document.querySelector("#email-label").hidden = true;
  form.elements.email.disabled = true;
  for(const name of ["password","confirm"]) {
    document.querySelector(`#${name}-label`).hidden = false;
    form.elements[name].disabled = false;
    form.elements[name].required = true;
  }
  document.querySelector("#submit").textContent = "Reset password";
}
form.onsubmit = async event => {
  event.preventDefault();
  const message = document.querySelector("#message"), button = document.querySelector("#submit");
  if(resetting && form.elements.password.value !== form.elements.confirm.value) {message.textContent="Passwords do not match.";return;}
  button.disabled=true;
  try {
    const response=await fetch('/dashboard/api/'+(resetting?'reset-password':'forgot-password'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(resetting ? {token:resetToken,password:form.elements.password.value} : {email:form.elements.email.value})});
    const data=await response.json();
    if(!response.ok) throw new Error(data.error || 'Unable to process your request.');
    message.textContent=data.message;
    if(resetting) {form.elements.password.value='';form.elements.confirm.value='';} else button.disabled=false;
  } catch(error) {message.textContent=error.message;button.disabled=false;}
};
