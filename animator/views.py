import json

from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from .forms import ProjectForm, RegisterForm
from .models import AnimationProject


def home(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    return render(request, 'animator/home.html')


def register_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    form = RegisterForm(request.POST or None)
    if request.method == 'POST' and form.is_valid():
        user = form.save()
        login(request, user)
        messages.success(request, 'Your studio account is ready.')
        return redirect('dashboard')
    return render(request, 'animator/auth.html', {'form': form, 'mode': 'register'})


def login_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    form = AuthenticationForm(request, data=request.POST or None)
    if request.method == 'POST' and form.is_valid():
        login(request, form.get_user())
        return redirect('dashboard')
    return render(request, 'animator/auth.html', {'form': form, 'mode': 'login'})


def logout_view(request):
    logout(request)
    return redirect('login')


@login_required
def dashboard(request):
    projects = request.user.animation_projects.all()
    form = ProjectForm(initial={'title': 'Untitled animation', 'width': 1280, 'height': 720, 'fps': 12})
    return render(request, 'animator/dashboard.html', {'projects': projects, 'form': form})


@login_required
@require_POST
def create_project(request):
    form = ProjectForm(request.POST)
    if form.is_valid():
        project = form.save(commit=False)
        project.owner = request.user
        project.project_data = default_project_data(project.width, project.height, project.fps)
        project.save()
        return redirect('editor', project_id=project.id)
    messages.error(request, 'Please check the project settings.')
    return redirect('dashboard')


@login_required
@require_POST
def delete_project(request, project_id):
    project = get_object_or_404(AnimationProject, id=project_id, owner=request.user)
    project.delete()
    messages.success(request, 'Project deleted.')
    return redirect('dashboard')


@login_required
def editor(request, project_id):
    project = get_object_or_404(AnimationProject, id=project_id, owner=request.user)
    return render(request, 'animator/editor.html', {'project': project})


@login_required
@require_POST
def save_project(request, project_id):
    project = get_object_or_404(AnimationProject, id=project_id, owner=request.user)
    try:
        payload = json.loads(request.body.decode('utf-8'))
    except json.JSONDecodeError:
        return JsonResponse({'ok': False, 'error': 'Invalid JSON'}, status=400)

    project.title = payload.get('title', project.title)[:120] or project.title
    project.fps = int(payload.get('fps', project.fps))
    project.width = int(payload.get('width', project.width))
    project.height = int(payload.get('height', project.height))
    project.project_data = payload.get('project_data', project.project_data)
    project.thumbnail = payload.get('thumbnail', project.thumbnail)
    project.save()
    return JsonResponse({'ok': True, 'updated_at': project.updated_at.isoformat()})


def default_project_data(width, height, fps):
    return {
        'version': 1,
        'width': width,
        'height': height,
        'fps': fps,
        'currentFrame': 0,
        'currentLayer': 0,
        'background': {'type': 'none', 'data': '', 'fit': 'cover'},
        'layers': [
            {
                'id': 'layer-1',
                'name': 'Sketch',
                'visible': True,
                'locked': False,
                'opacity': 1,
                'blend': 'source-over',
            }
        ],
        'frames': [{'duration': 1, 'layers': {'layer-1': ''}} for _ in range(12)],
        'audio': [],
    }

# Create your views here.
