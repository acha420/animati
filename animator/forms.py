from django import forms
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.models import User

from .models import AnimationProject


class RegisterForm(UserCreationForm):
    email = forms.EmailField(required=False)

    class Meta:
        model = User
        fields = ('username', 'email', 'password1', 'password2')


class ProjectForm(forms.ModelForm):
    class Meta:
        model = AnimationProject
        fields = ('title', 'width', 'height', 'fps')
        widgets = {
            'title': forms.TextInput(attrs={'placeholder': 'Project name'}),
            'width': forms.NumberInput(attrs={'min': 320, 'max': 3840}),
            'height': forms.NumberInput(attrs={'min': 240, 'max': 2160}),
            'fps': forms.NumberInput(attrs={'min': 1, 'max': 60}),
        }
